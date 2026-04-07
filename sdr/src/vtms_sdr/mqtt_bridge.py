"""MQTT bridge for SDR StateManager.

Publishes state updates to ``{prefix}sdr/state/{key}`` topics with retain,
and subscribes to ``{prefix}sdr/control/#`` for control commands back to
the session.  Debounces ``signal_power`` to max 5 Hz.

Also handles frequency scan requests via ``{prefix}sdr/scan/start`` and
``{prefix}sdr/scan/cancel``, running scans in a background thread and
publishing progress/status/results back over MQTT.
"""

from __future__ import annotations

import json
import logging
import threading
import time
from typing import Any

import paho.mqtt.client as mqtt

from .scanner import (
    ChannelScore,
    FrequencyScanner,
    ScanReport,
    ScanResult,
    compute_channel_scores,
)
from .sdr import SDRDevice
from .state import StateManager

logger = logging.getLogger(__name__)

__all__ = ["MqttBridge"]

# Minimum interval between signal_power publishes (200 ms = 5 Hz)
_SIGNAL_POWER_MIN_INTERVAL = 0.2


def _scan_result_to_dict(result: ScanResult) -> dict[str, Any]:
    d: dict[str, Any] = {
        "frequency_hz": result.frequency_hz,
        "frequency_str": result.frequency_str,
        "power_db": result.power_db,
        "active": result.active,
    }
    if result.active_count or result.total_passes:
        d["active_count"] = result.active_count
        d["total_passes"] = result.total_passes
    return d


def _channel_score_to_dict(score: ChannelScore) -> dict[str, Any]:
    return {
        "frequency_hz": score.frequency_hz,
        "frequency_str": score.frequency_str,
        "power_db": score.max_power_db,
        "active": score.active_ratio > 0,
        "score": score.score,
        "status": score.status,
    }


class MqttBridge:
    """Bridges a :class:`StateManager` to an MQTT broker.

    - State changes → published to ``{prefix}sdr/state/{key}``
    - Control messages from ``{prefix}sdr/control/{action}`` → dispatched
      to StateManager control handlers
    - Scan commands from ``{prefix}sdr/scan/start`` → runs a
      :class:`FrequencyScanner` in a background thread
    """

    def __init__(
        self,
        state_manager: StateManager,
        *,
        broker: str,
        port: int = 1883,
        prefix: str = "lemons/",
        sdr_device_index: int = 0,
        sdr_gain: str | float = "auto",
        sdr_ppm: int = 0,
        alert_tx=None,
    ) -> None:
        self._state_manager = state_manager
        self._broker = broker
        self._port = port
        self._prefix = prefix if prefix.endswith("/") else prefix + "/"
        self._client: mqtt.Client | None = None
        self._started = False
        self._unsubscribe: Any = None
        self._last_signal_power_time: float = 0.0

        self._sdr_device_index = sdr_device_index
        self._sdr_gain = sdr_gain
        self._sdr_ppm = sdr_ppm
        self._scan_thread: threading.Thread | None = None
        self._scan_scanner: FrequencyScanner | None = None
        self._scan_lock = threading.Lock()
        self._alert_tx = alert_tx

    def start(self) -> None:
        """Connect to the broker and begin bridging state/control."""
        if self._started:
            return

        self._client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
        self._client.on_connect = self._on_connect
        self._client.on_message = self._on_message
        self._client.connect(self._broker, self._port)
        self._client.loop_start()

        self._unsubscribe = self._state_manager.subscribe(self._on_state_change)
        self._started = True

    def stop(self) -> None:
        """Disconnect from the broker and stop bridging."""
        if not self._started:
            return

        self._cancel_scan()

        if self._unsubscribe is not None:
            self._unsubscribe()
            self._unsubscribe = None

        if self._client is not None:
            self._client.loop_stop()
            self._client.disconnect()
            self._client = None

        self._started = False

    # -- MQTT callbacks -------------------------------------------------------

    def _on_connect(self, client, userdata, flags, reason_code, properties) -> None:
        """Subscribe to control and scan topics on (re)connect."""
        control_topic = f"{self._prefix}sdr/control/#"
        scan_topic = f"{self._prefix}sdr/scan/#"
        client.subscribe(control_topic)
        client.subscribe(scan_topic)
        logger.info("Subscribed to %s and %s", control_topic, scan_topic)

        if self._alert_tx is not None:
            alert_topic = f"{self._prefix}alert/tx"
            client.subscribe(alert_topic)
            logger.info("Subscribed to %s", alert_topic)

    def _on_message(self, client, userdata, msg) -> None:
        """Route incoming MQTT messages to control or scan handlers."""
        control_prefix = f"{self._prefix}sdr/control/"
        scan_prefix = f"{self._prefix}sdr/scan/"

        if msg.topic.startswith(control_prefix):
            self._handle_control(msg, control_prefix)
        elif msg.topic.startswith(scan_prefix):
            self._handle_scan(msg, scan_prefix)
        elif msg.topic == f"{self._prefix}alert/tx":
            self._handle_alert_tx(msg)

    def _handle_control(self, msg, control_prefix: str) -> None:
        action = msg.topic[len(control_prefix) :]
        payload_str = msg.payload.decode("utf-8", errors="replace")

        try:
            value = json.loads(payload_str)
        except (json.JSONDecodeError, ValueError):
            value = payload_str

        logger.debug("Control command: %s = %r", action, value)
        self._state_manager.dispatch_control(action, value)

    def _handle_scan(self, msg, scan_prefix: str) -> None:
        action = msg.topic[len(scan_prefix) :]

        if action == "start":
            payload_str = msg.payload.decode("utf-8", errors="replace")
            try:
                config = json.loads(payload_str)
            except (json.JSONDecodeError, ValueError):
                logger.warning("Invalid scan config payload: %s", payload_str)
                self._publish_scan("status", "error")
                return
            self._start_scan(config)

        elif action == "cancel":
            self._cancel_scan()

    def _handle_alert_tx(self, msg) -> None:
        """Handle an alert TX request from MQTT."""
        if self._alert_tx is None:
            return

        try:
            payload = json.loads(msg.payload.decode("utf-8", errors="replace"))
            text = payload.get("text", "")
            alert_type = payload.get("alert_type", "default")
            if text:
                threading.Thread(
                    target=self._alert_tx.speak,
                    args=(text, alert_type),
                    daemon=True,
                    name="alert-tx",
                ).start()
        except (json.JSONDecodeError, ValueError):
            logger.warning("Invalid alert TX payload: %s", msg.payload)

    # -- State publishing -----------------------------------------------------

    def _on_state_change(self, key: str, value: Any) -> None:
        """Publish state change to MQTT, debouncing signal_power."""
        if self._client is None:
            return

        if key == "signal_power":
            now = time.monotonic()
            if now - self._last_signal_power_time < _SIGNAL_POWER_MIN_INTERVAL:
                return
            self._last_signal_power_time = now

        topic = f"{self._prefix}sdr/state/{key}"

        if isinstance(value, (dict, list)):
            payload = json.dumps(value)
        else:
            payload = str(value)

        self._client.publish(topic, payload, retain=True)

    def _publish_scan(self, key: str, value: Any) -> None:
        """Publish to ``{prefix}sdr/scan/{key}`` (no retain)."""
        if self._client is None:
            return
        topic = f"{self._prefix}sdr/scan/{key}"
        if isinstance(value, (dict, list)):
            payload = json.dumps(value)
        else:
            payload = str(value)
        self._client.publish(topic, payload, retain=False)

    # -- Scan lifecycle -------------------------------------------------------

    def _start_scan(self, config: dict[str, Any]) -> None:
        with self._scan_lock:
            if self._scan_thread is not None and self._scan_thread.is_alive():
                logger.warning("Scan already in progress, ignoring start request")
                return

        mode = config.get("mode", "active")
        if mode not in ("active", "clear", "recommend"):
            logger.warning("Unknown scan mode: %s", mode)
            self._publish_scan("status", "error")
            return

        required = ("start_hz", "end_hz", "step_hz")
        if not all(k in config for k in required):
            logger.warning("Scan config missing required fields: %s", config)
            self._publish_scan("status", "error")
            return

        self._publish_scan("status", "scanning")
        self._publish_scan("progress", "0")

        thread = threading.Thread(
            target=self._run_scan,
            args=(config,),
            daemon=True,
            name="mqtt-scan",
        )
        with self._scan_lock:
            self._scan_thread = thread
        thread.start()

    def _cancel_scan(self) -> None:
        with self._scan_lock:
            scanner = self._scan_scanner
            thread = self._scan_thread

        if scanner is not None:
            scanner._stopped = True

        if thread is not None:
            thread.join(timeout=5.0)

        self._publish_scan("status", "idle")

    def _run_scan(self, config: dict[str, Any]) -> None:
        mode = config["mode"]
        start_hz = int(config["start_hz"])
        end_hz = int(config["end_hz"])
        step_hz = int(config["step_hz"])
        threshold_db = float(config.get("threshold_db", -30.0))
        duration_sec = float(config.get("duration_sec", 300.0))

        def on_progress(current: int, total: int) -> None:
            if total > 0:
                pct = int(current / total * 100)
                self._publish_scan("progress", str(pct))

        try:
            sdr = SDRDevice(device_index=self._sdr_device_index)
            sdr.open()
            sdr.configure(
                center_freq=start_hz,
                gain=self._sdr_gain,
                ppm=self._sdr_ppm,
            )
        except Exception:
            logger.exception("Failed to open SDR device for scan")
            self._publish_scan("status", "error")
            with self._scan_lock:
                self._scan_thread = None
                self._scan_scanner = None
            return

        try:
            scanner = FrequencyScanner(
                sdr,
                threshold_db=threshold_db,
                gain=self._sdr_gain,
                ppm=self._sdr_ppm,
                progress_callback=on_progress,
            )
            with self._scan_lock:
                self._scan_scanner = scanner

            if mode == "active":
                report = scanner.scan_active(start_hz, end_hz, step_hz)
            elif mode == "clear":
                report = scanner.scan_clear(
                    start_hz, end_hz, step_hz, duration_sec=duration_sec
                )
            else:
                report = scanner.scan_recommend(
                    start_hz, end_hz, step_hz, duration_sec=duration_sec
                )

            results = self._format_results(report)
            self._publish_scan("results", results)
            self._publish_scan("progress", "100")
            self._publish_scan("status", "complete")

        except Exception:
            logger.exception("Scan failed")
            self._publish_scan("status", "error")

        finally:
            try:
                sdr.close()
            except Exception:
                pass
            with self._scan_lock:
                self._scan_thread = None
                self._scan_scanner = None

    @staticmethod
    def _format_results(report: ScanReport) -> list[dict[str, Any]]:
        if report.mode == "recommend":
            scores = compute_channel_scores(report)
            return [_channel_score_to_dict(s) for s in scores]
        return [_scan_result_to_dict(r) for r in report.results]
