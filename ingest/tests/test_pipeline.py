"""Tests for vtms_ingest.server — message parsing, batching, flush, shutdown."""

import json
from datetime import datetime, timezone
from unittest.mock import MagicMock

import psycopg2
import pytest

from vtms_ingest.config import CalibrationEntry, Config
from vtms_ingest.server import IngestPipeline, parse_payload


# ── parse_payload ───────────────────────────────────────────────────


class TestParsePayload:
    """parse_payload handles JSON and legacy formats."""

    def test_json_value_and_ts(self):
        raw = json.dumps({"value": 42, "ts": "2024-06-01T12:00:00+00:00"})
        value_json, ts = parse_payload(raw)
        assert json.loads(value_json) == 42
        assert ts == datetime(2024, 6, 1, 12, 0, 0, tzinfo=timezone.utc)

    def test_json_value_without_ts(self):
        raw = json.dumps({"value": 99.5})
        value_json, ts = parse_payload(raw)
        assert json.loads(value_json) == 99.5
        assert ts is None

    def test_json_value_with_naive_ts(self):
        raw = json.dumps({"value": 1, "ts": "2024-06-01T12:00:00"})
        value_json, ts = parse_payload(raw)
        assert ts is not None
        assert ts.tzinfo == timezone.utc  # naive → UTC

    def test_json_value_with_invalid_ts(self):
        raw = json.dumps({"value": 1, "ts": "not-a-date"})
        value_json, ts = parse_payload(raw)
        assert json.loads(value_json) == 1
        assert ts is None

    def test_json_dict_without_value_key(self):
        """A valid JSON dict but without 'value' key → treated as legacy."""
        raw = json.dumps({"speed": 60})
        value_json, ts = parse_payload(raw)
        # Falls through to legacy path — raw string wrapped
        assert json.loads(value_json) == '{"speed": 60}'
        assert ts is None

    def test_legacy_string(self):
        raw = "3200"
        value_json, ts = parse_payload(raw)
        assert json.loads(value_json) == "3200"
        assert ts is None

    def test_legacy_non_json(self):
        raw = "hello world"
        value_json, ts = parse_payload(raw)
        assert json.loads(value_json) == "hello world"
        assert ts is None

    def test_json_value_string(self):
        raw = json.dumps({"value": "some text", "ts": "2024-01-01T00:00:00Z"})
        value_json, ts = parse_payload(raw)
        assert json.loads(value_json) == "some text"
        assert ts is not None


# ── IngestPipeline ──────────────────────────────────────────────────


def _make_config(**overrides) -> Config:
    """Create a Config suitable for testing (small batch, fast flush)."""
    defaults = {
        "postgres_user": "test",
        "postgres_password": "test",
        "postgres_host": "localhost",
        "postgres_database": "vtms",
        "postgres_port": 5432,
        "batch_size": 3,
        "flush_interval": 60.0,  # long — we trigger flush manually
        "log_level": "DEBUG",
        "calibration_config_path": "/nonexistent/config.json",  # no calibration by default
    }
    defaults.update(overrides)
    cfg = Config()
    for k, v in defaults.items():
        setattr(cfg, k, v)
    return cfg


def _make_pipeline(cfg=None) -> IngestPipeline:
    """Build an IngestPipeline with a mocked DB (no real connections)."""
    pipeline = IngestPipeline(cfg or _make_config())

    # Mock DB connection + cursor
    pipeline.con = MagicMock()
    pipeline.con.closed = False
    pipeline.cur = MagicMock()

    return pipeline


class TestBatchAccumulation:
    """Messages accumulate and auto-flush at batch_size."""

    def test_buffer_grows(self):
        p = _make_pipeline()
        p.enqueue("lemons/RPM", "1000")
        p.enqueue("lemons/RPM", "2000")
        assert len(p._buffer) == 2
        p.cur.executemany.assert_not_called()

    def test_flush_at_batch_size(self):
        p = _make_pipeline()  # batch_size=3
        p.enqueue("lemons/RPM", "1000")
        p.enqueue("lemons/RPM", "2000")
        p.enqueue("lemons/RPM", "3000")
        # Should have flushed
        assert len(p._buffer) == 0
        p.cur.executemany.assert_called_once()
        args = p.cur.executemany.call_args
        assert len(args[0][1]) == 3  # 3 rows

    def test_manual_flush(self):
        p = _make_pipeline()
        p.enqueue("lemons/RPM", "1000")
        assert len(p._buffer) == 1
        p.flush()
        assert len(p._buffer) == 0
        p.cur.executemany.assert_called_once()

    def test_flush_empty_buffer_is_noop(self):
        p = _make_pipeline()
        p.flush()
        p.cur.executemany.assert_not_called()


class TestMessageParsing:
    """on_message correctly parses and enqueues."""

    def test_on_message_json(self):
        p = _make_pipeline()
        msg = MagicMock()
        msg.topic = "lemons/RPM"
        msg.payload = json.dumps({"value": 3200, "ts": "2024-06-01T12:00:00Z"}).encode()

        p.on_message(None, None, msg)
        assert len(p._buffer) == 1
        metric, value_json, ts = p._buffer[0]
        assert metric == "lemons/RPM"
        assert json.loads(value_json) == 3200
        assert ts is not None

    def test_on_message_legacy(self):
        p = _make_pipeline()
        msg = MagicMock()
        msg.topic = "lemons/SPEED"
        msg.payload = b"55"

        p.on_message(None, None, msg)
        assert len(p._buffer) == 1
        metric, value_json, ts = p._buffer[0]
        assert metric == "lemons/SPEED"
        assert json.loads(value_json) == "55"
        assert ts is None


class TestDBReconnect:
    """Flush reconnects on OperationalError."""

    def test_reconnect_on_flush(self):
        p = _make_pipeline()

        # First executemany raises OperationalError
        p.cur.executemany.side_effect = [
            psycopg2.OperationalError("connection lost"),
            None,  # succeeds after reconnect
        ]

        # Mock _reconnect_db to just reset the mock cursor
        def fake_reconnect():
            p.cur = MagicMock()

        p._reconnect_db = MagicMock(side_effect=fake_reconnect)

        p.enqueue("lemons/RPM", "1000")
        p.flush()

        p._reconnect_db.assert_called_once()
        # Second cursor should have had executemany called
        p.cur.executemany.assert_called_once()

    def test_reconnect_failure_logs_lost_rows(self):
        p = _make_pipeline()
        p.cur.executemany.side_effect = psycopg2.OperationalError("gone")
        p._reconnect_db = MagicMock(side_effect=psycopg2.Error("reconnect failed"))

        p.enqueue("lemons/RPM", "1000")
        p.flush()  # should not raise

        p._reconnect_db.assert_called_once()
        assert len(p._buffer) == 0  # buffer was cleared even on failure


class TestGracefulShutdown:
    """shutdown() flushes remaining buffer."""

    def test_shutdown_flushes_buffer(self):
        p = _make_pipeline()
        p.mqttc = MagicMock()
        p.enqueue("lemons/RPM", "1000")
        p.enqueue("lemons/RPM", "2000")
        assert len(p._buffer) == 2

        p.shutdown()

        assert len(p._buffer) == 0
        p.cur.executemany.assert_called_once()
        p.mqttc.disconnect.assert_called_once()

    def test_shutdown_cancels_timer(self):
        p = _make_pipeline()
        p.mqttc = MagicMock()
        timer = MagicMock()
        p._flush_timer = timer

        p.shutdown()

        timer.cancel.assert_called_once()
        assert p._shutdown is True

    def test_shutdown_closes_db(self):
        p = _make_pipeline()
        p.mqttc = MagicMock()

        p.shutdown()

        p.con.close.assert_called_once()

    def test_shutdown_empty_buffer_no_flush(self):
        p = _make_pipeline()
        p.mqttc = MagicMock()

        p.shutdown()

        p.cur.executemany.assert_not_called()


class TestScheduleFlush:
    """Timer-based periodic flush."""

    def test_schedule_creates_timer(self):
        p = _make_pipeline(_make_config(flush_interval=10.0))
        p._schedule_flush()
        assert p._flush_timer is not None
        assert p._flush_timer.is_alive()
        # Clean up
        p._flush_timer.cancel()

    def test_schedule_replaces_existing_timer(self):
        p = _make_pipeline(_make_config(flush_interval=10.0))
        p._schedule_flush()
        first = p._flush_timer
        p._schedule_flush()
        second = p._flush_timer
        assert first is not second
        # Clean up
        second.cancel()

    def test_no_schedule_after_shutdown(self):
        p = _make_pipeline()
        p._shutdown = True
        p._schedule_flush()
        assert p._flush_timer is None


# ── Calibration in Pipeline ─────────────────────────────────────────


def _make_calibrated_pipeline(
    calibration: dict[str, CalibrationEntry],
) -> IngestPipeline:
    """Build a pipeline with specific calibration entries injected."""
    p = _make_pipeline()
    p._calibration = calibration
    return p


class TestCalibrationInPipeline:
    """enqueue() applies calibration transforms before buffering."""

    def test_calibrated_numeric_value(self):
        cal = {
            "lemons/analog/fuel": CalibrationEntry(
                topic="lemons/analog/fuel", scale=0.5, offset=10.0
            )
        }
        p = _make_calibrated_pipeline(cal)
        # raw value 100 → (100 * 0.5) + 10 = 60
        p.enqueue("lemons/analog/fuel", json.dumps({"value": 100}))
        assert len(p._buffer) == 1
        metric, value_json, ts = p._buffer[0]
        assert metric == "lemons/analog/fuel"
        assert json.loads(value_json) == 60.0

    def test_calibrated_with_clamping(self):
        cal = {
            "lemons/analog/fuel": CalibrationEntry(
                topic="lemons/analog/fuel",
                scale=1.0,
                offset=0.0,
                clamp_min=0.0,
                clamp_max=100.0,
            )
        }
        p = _make_calibrated_pipeline(cal)
        p.enqueue("lemons/analog/fuel", json.dumps({"value": 200}))
        _, value_json, _ = p._buffer[0]
        assert json.loads(value_json) == 100.0

    def test_no_calibration_for_topic_passes_through(self):
        cal = {
            "lemons/analog/fuel": CalibrationEntry(
                topic="lemons/analog/fuel", scale=2.0, offset=0.0
            )
        }
        p = _make_calibrated_pipeline(cal)
        # Different topic — no calibration applied
        p.enqueue("lemons/RPM", json.dumps({"value": 3200}))
        _, value_json, _ = p._buffer[0]
        assert json.loads(value_json) == 3200  # unchanged

    def test_non_numeric_skips_calibration(self):
        cal = {
            "lemons/DTC/latest": CalibrationEntry(
                topic="lemons/DTC/latest", scale=2.0, offset=0.0
            )
        }
        p = _make_calibrated_pipeline(cal)
        p.enqueue("lemons/DTC/latest", json.dumps({"value": "P0301"}))
        _, value_json, _ = p._buffer[0]
        assert json.loads(value_json) == "P0301"  # string, not calibrated

    def test_calibration_preserves_timestamp(self):
        cal = {
            "lemons/SPEED": CalibrationEntry(
                topic="lemons/SPEED", scale=1.609, offset=0.0
            )
        }
        p = _make_calibrated_pipeline(cal)
        payload = json.dumps({"value": 60, "ts": "2024-06-01T12:00:00+00:00"})
        p.enqueue("lemons/SPEED", payload)
        metric, value_json, ts = p._buffer[0]
        assert ts == datetime(2024, 6, 1, 12, 0, 0, tzinfo=timezone.utc)
        assert json.loads(value_json) == pytest.approx(96.54)  # 60 * 1.609

    def test_legacy_numeric_string_calibrated(self):
        cal = {
            "lemons/RPM": CalibrationEntry(topic="lemons/RPM", scale=1.0, offset=100.0)
        }
        p = _make_calibrated_pipeline(cal)
        # Legacy payload: plain string "3200" → parsed as JSON string,
        # but the calibration tries float() on the parsed JSON value.
        # parse_payload("3200") → ('"3200"', None) → json.loads('"3200"') = "3200"
        # float("3200") = 3200.0 → (3200 * 1) + 100 = 3300
        p.enqueue("lemons/RPM", "3200")
        _, value_json, _ = p._buffer[0]
        assert json.loads(value_json) == 3300.0

    def test_empty_calibration_no_effect(self):
        p = _make_calibrated_pipeline({})
        p.enqueue("lemons/RPM", json.dumps({"value": 42}))
        _, value_json, _ = p._buffer[0]
        assert json.loads(value_json) == 42


class TestFuelWatcherIntegration:

    def test_fuel_message_reaches_watcher(self):
        p = _make_pipeline()
        assert hasattr(p, "fuel_watcher")
        assert p._fuel_topic == "lemons/fuel/fuel_level"

    def test_fuel_watcher_record_called_on_fuel_message(self):
        p = _make_pipeline()
        p.fuel_watcher.record = MagicMock()

        msg = MagicMock()
        msg.topic = "lemons/fuel/fuel_level"
        msg.payload = b"45.2"

        p.on_message(None, None, msg)

        p.fuel_watcher.record.assert_called_once()
        args = p.fuel_watcher.record.call_args[0]
        assert args[1] == pytest.approx(45.2)

    def test_non_fuel_message_does_not_trigger_watcher(self):
        p = _make_pipeline()
        p.fuel_watcher.record = MagicMock()

        msg = MagicMock()
        msg.topic = "lemons/RPM"
        msg.payload = b"3200"

        p.on_message(None, None, msg)

        p.fuel_watcher.record.assert_not_called()
