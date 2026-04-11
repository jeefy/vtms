#!/usr/bin/env python3
"""
VTMS Ingest Server

Subscribes to MQTT telemetry topics and persists messages to PostgreSQL
using batch inserts for throughput.
"""

import json
import logging
import signal
import sys
import threading
import time
from datetime import datetime, timezone

import paho.mqtt.client as mqtt
import psycopg2

from vtms_ingest.config import CalibrationEntry, Config, config, load_calibration
from vtms_ingest.fuel_watcher import FuelWatcher

logger = logging.getLogger("vtms_ingest")

TELEMETRY_TOPICS = [
    "lemons/RPM",
    "lemons/SPEED",
    "lemons/COOLANT_TEMP",
    "lemons/OIL_TEMP",
    "lemons/THROTTLE_POS",
    "lemons/ENGINE_LOAD",
    "lemons/gps/#",
    "lemons/DTC/#",
    "lemons/fuel/#",
    "lemons/oil/#",
    "lemons/egt/#",
    "lemons/spare/#",
]

CREATE_TABLE_SQL = """
CREATE TABLE IF NOT EXISTS telemetry (
    id BIGSERIAL PRIMARY KEY,
    metric VARCHAR(255) NOT NULL,
    value JSONB,
    ts TIMESTAMPTZ,
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)
"""

CREATE_INDEX_SQL = """
CREATE INDEX IF NOT EXISTS idx_telemetry_metric_received_at
ON telemetry(metric, received_at)
"""

INSERT_SQL = """
INSERT INTO telemetry (metric, value, ts) VALUES (%s, %s, %s)
"""


def parse_payload(raw: str) -> tuple:
    """Parse an MQTT payload string into (json_value, timestamp).

    Tries JSON ``{"value": X, "ts": T}`` first. Falls back to wrapping
    the raw string as ``{"value": raw}`` with ``ts=None``.

    Returns:
        (json_string, ts_or_none) ready for INSERT.
    """
    try:
        data = json.loads(raw)
        if isinstance(data, dict) and "value" in data:
            ts_raw = data.get("ts")
            ts = None
            if ts_raw is not None:
                try:
                    ts = datetime.fromisoformat(str(ts_raw))
                    if ts.tzinfo is None:
                        ts = ts.replace(tzinfo=timezone.utc)
                except (ValueError, TypeError):
                    ts = None
            return json.dumps(data["value"]), ts
    except (json.JSONDecodeError, TypeError):
        pass

    # Legacy / non-JSON payload
    return json.dumps(raw), None


class IngestPipeline:
    """Owns MQTT client, DB connection, and batched message buffer."""

    def __init__(self, cfg: Config | None = None):
        self.cfg = cfg or config
        self._buffer: list[tuple] = []
        self._buffer_lock = threading.Lock()
        self._flush_timer: threading.Timer | None = None
        self._shutdown = False

        self.con: psycopg2.extensions.connection | None = None
        self.cur: psycopg2.extensions.cursor | None = None
        self.mqttc: mqtt.Client | None = None

        # Load calibration entries (topic → CalibrationEntry)
        self._calibration: dict[str, CalibrationEntry] = load_calibration(
            self.cfg.calibration_config_path
        )

        self.fuel_watcher = FuelWatcher(
            threshold_pct=self.cfg.refuel_threshold_pct,
            window_secs=self.cfg.refuel_window_secs,
            cooldown_secs=self.cfg.refuel_cooldown_secs,
        )
        self._fuel_topic = self.cfg.fuel_topic

    # ── DB helpers ──────────────────────────────────────────────────

    def _connect_db(self):
        """Open (or re-open) a PostgreSQL connection."""
        cfg = self.cfg
        self.con = psycopg2.connect(
            host=cfg.postgres_host,
            database=cfg.postgres_database,
            user=cfg.postgres_user,
            password=cfg.postgres_password,
            port=cfg.postgres_port,
        )
        self.con.set_session(autocommit=False)
        self.cur = self.con.cursor()
        logger.info("PostgreSQL connection established")

    def _ensure_schema(self):
        """Create the telemetry table and index if they don't exist."""
        self.cur.execute(CREATE_TABLE_SQL)
        self.cur.execute(CREATE_INDEX_SQL)
        self.con.commit()
        logger.info("Schema ensured")

    def _init_fuel_watcher(self):
        """Wire the fuel watcher's DB methods to this pipeline's connection."""
        pipeline = self

        def get_active_session_id() -> int | None:
            try:
                cur = pipeline.con.cursor()
                cur.execute(
                    "SELECT id FROM sessions WHERE started_at IS NOT NULL AND ended_at IS NULL LIMIT 1"
                )
                row = cur.fetchone()
                cur.close()
                return row[0] if row else None
            except Exception as e:
                logger.warning("Failed to query active session: %s", e)
                return None

        def insert_refuel_event(
            session_id: int, fuel_start: float, fuel_end: float, ts: float
        ) -> None:
            try:
                detected_at = datetime.fromtimestamp(ts, tz=timezone.utc)
                cur = pipeline.con.cursor()
                cur.execute(
                    "INSERT INTO refuel_events (session_id, detected_at, fuel_start, fuel_end) VALUES (%s, %s, %s, %s)",
                    (session_id, detected_at, fuel_start, fuel_end),
                )
                pipeline.con.commit()
                cur.close()
            except Exception as e:
                logger.error("Failed to insert refuel event: %s", e)
                try:
                    pipeline.con.rollback()
                except Exception:
                    pass

        self.fuel_watcher._get_active_session_id = get_active_session_id
        self.fuel_watcher._insert_refuel_event = insert_refuel_event

    def _reconnect_db(self):
        """Try to reconnect to PostgreSQL."""
        try:
            if self.con and not self.con.closed:
                try:
                    self.con.close()
                except Exception:
                    pass
            self._connect_db()
            logger.info("DB reconnected")
        except psycopg2.Error as e:
            logger.error("DB reconnect failed: %s", e)
            raise

    # ── Buffer / flush ──────────────────────────────────────────────

    def _schedule_flush(self):
        """Start (or restart) the periodic flush timer."""
        if self._shutdown:
            return
        if self._flush_timer is not None:
            self._flush_timer.cancel()
        self._flush_timer = threading.Timer(self.cfg.flush_interval, self._timer_flush)
        self._flush_timer.daemon = True
        self._flush_timer.start()

    def _timer_flush(self):
        """Called by the Timer — flush whatever is in the buffer."""
        self.flush()
        if not self._shutdown:
            self._schedule_flush()

    def enqueue(self, metric: str, raw_payload: str):
        """Parse a message, apply calibration if configured, and add it to the buffer.

        Flushes automatically when ``batch_size`` is reached.
        """
        value_json, ts = parse_payload(raw_payload)

        # Apply calibration transform when the topic has a matching entry
        cal = self._calibration.get(metric)
        if cal is not None:
            try:
                raw_value = json.loads(value_json)
                numeric = float(raw_value)
                calibrated = cal.apply(numeric)
                value_json = json.dumps(calibrated)
            except (ValueError, TypeError):
                # Non-numeric value — skip calibration, store as-is
                pass

        with self._buffer_lock:
            self._buffer.append((metric, value_json, ts))
            if len(self._buffer) >= self.cfg.batch_size:
                self._flush_locked()

    def flush(self):
        """Flush the current buffer to PostgreSQL (thread-safe)."""
        with self._buffer_lock:
            self._flush_locked()

    def _flush_locked(self):
        """Flush while holding ``_buffer_lock``.  Do NOT call directly."""
        if not self._buffer:
            return
        batch = list(self._buffer)
        self._buffer.clear()

        try:
            self.cur.executemany(INSERT_SQL, batch)
            self.con.commit()
            logger.debug("Flushed %d rows", len(batch))
        except psycopg2.OperationalError as e:
            logger.warning("DB error during flush: %s — reconnecting", e)
            try:
                self._reconnect_db()
                self.cur.executemany(INSERT_SQL, batch)
                self.con.commit()
                logger.info("Flushed %d rows after reconnect", len(batch))
            except psycopg2.Error as re_err:
                logger.error(
                    "Lost %d rows — flush failed after reconnect: %s",
                    len(batch),
                    re_err,
                )
        except psycopg2.Error as e:
            logger.error("Flush failed (%d rows lost): %s", len(batch), e)
            try:
                self.con.rollback()
            except Exception:
                pass

    # ── MQTT callbacks ──────────────────────────────────────────────

    def on_connect(self, client, userdata, flags, reason_code, properties):
        logger.info("MQTT connected (rc=%s)", reason_code)
        for topic in TELEMETRY_TOPICS:
            client.subscribe(topic)

    def on_disconnect(self, client, userdata, flags, reason_code, properties):
        logger.warning("MQTT disconnected (rc=%s), will auto-reconnect", reason_code)

    def on_message(self, client, userdata, msg):
        try:
            payload_str = msg.payload.decode("utf-8")
        except Exception as e:
            logger.error("Failed to decode payload on %s: %s", msg.topic, e)
            return
        logger.debug("%s %s", msg.topic, payload_str)
        self.enqueue(msg.topic, payload_str)

        # Feed fuel readings to the watcher
        if msg.topic == self._fuel_topic:
            try:
                fuel_pct = float(msg.payload.decode("utf-8"))
                self.fuel_watcher.record(time.time(), fuel_pct)
            except (ValueError, UnicodeDecodeError):
                pass

    # ── Lifecycle ───────────────────────────────────────────────────

    def start(self):
        """Connect to DB and MQTT, then enter the event loop."""
        logger.info("VTMS Ingest starting — Not Fast Not Furious!")
        self.cfg.validate_postgres()
        self.cfg.validate_batching()

        self._connect_db()
        self._ensure_schema()
        self._init_fuel_watcher()

        self.mqttc = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
        self.mqttc.on_connect = self.on_connect
        self.mqttc.on_disconnect = self.on_disconnect
        self.mqttc.on_message = self.on_message
        self.mqttc.connect(
            self.cfg.mqtt_server, self.cfg.mqtt_port, self.cfg.mqtt_keepalive
        )

        self._schedule_flush()

        signal.signal(signal.SIGINT, self._signal_handler)
        signal.signal(signal.SIGTERM, self._signal_handler)

        self.mqttc.loop_forever()

    def shutdown(self):
        """Gracefully stop: flush buffer, close MQTT and DB."""
        logger.info("Shutting down…")
        self._shutdown = True

        if self._flush_timer is not None:
            self._flush_timer.cancel()

        # Flush remaining messages
        self.flush()

        if self.mqttc:
            self.mqttc.disconnect()
            self.mqttc.loop_stop()

        if self.con and not self.con.closed:
            self.con.close()

        logger.info("Shutdown complete")

    def _signal_handler(self, signum, frame):
        self.shutdown()
        sys.exit(0)


def _configure_logging(level_name: str):
    """Set up structured logging to stderr."""
    level = getattr(logging, level_name.upper(), logging.INFO)
    logging.basicConfig(
        level=level,
        format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
        datefmt="%Y-%m-%dT%H:%M:%S%z",
        stream=sys.stderr,
    )


def main():
    """Entry point for the ingest server."""
    _configure_logging(config.log_level)
    pipeline = IngestPipeline(config)
    pipeline.start()


if __name__ == "__main__":
    main()
