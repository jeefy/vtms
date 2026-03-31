"""Tests for mqtt_bridge.py: MQTT bridge for SDR StateManager."""

from __future__ import annotations

import json
from unittest.mock import MagicMock, patch

import pytest


class TestMqttBridgeImport:
    """Test MqttBridge is importable."""

    def test_can_import(self):
        from vtms_sdr.mqtt_bridge import MqttBridge


class TestMqttBridgeInit:
    """Test MqttBridge construction."""

    def test_accepts_state_manager(self):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost")
        assert bridge._state_manager is sm

    def test_default_prefix(self):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost")
        assert bridge._prefix == "lemons/"

    def test_custom_prefix(self):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="test/")
        assert bridge._prefix == "test/"

    def test_prefix_trailing_slash_added(self):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="test")
        assert bridge._prefix == "test/"

    def test_default_port(self):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost")
        assert bridge._port == 1883


class TestMqttBridgeStatePublishing:
    """Test that state changes are published to MQTT topics."""

    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_publishes_scalar_as_string(self, MockClient):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        mock_client = MockClient.return_value
        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")
        bridge.start()

        sm.update("freq", 146_520_000)

        mock_client.publish.assert_called_with(
            "lemons/sdr/state/freq", "146520000", retain=True
        )

    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_publishes_dict_as_json(self, MockClient):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        mock_client = MockClient.return_value
        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")
        bridge.start()

        data = {"text": "hello", "ts": 1.0}
        sm.update("last_transcription", data)

        call_args = mock_client.publish.call_args
        assert call_args[0][0] == "lemons/sdr/state/last_transcription"
        assert json.loads(call_args[0][1]) == data
        assert call_args[1]["retain"] is True

    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_publishes_list_as_json(self, MockClient):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        mock_client = MockClient.return_value
        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")
        bridge.start()

        items = [1, 2, 3]
        sm.update("scan_results", items)

        call_args = mock_client.publish.call_args
        assert json.loads(call_args[0][1]) == items

    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_publishes_float_as_string(self, MockClient):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        mock_client = MockClient.return_value
        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")
        bridge.start()

        sm.update("squelch_db", -25.5)

        mock_client.publish.assert_called_with(
            "lemons/sdr/state/squelch_db", "-25.5", retain=True
        )


class TestMqttBridgeSignalDebounce:
    """Test signal_power debounce to max 5 Hz."""

    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_signal_power_debounced(self, MockClient):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        mock_client = MockClient.return_value
        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")
        bridge.start()

        # Rapid-fire signal_power updates
        for i in range(20):
            sm.update("signal_power", float(-50 + i))

        # Should have published fewer than 20 times due to debounce
        signal_calls = [
            c
            for c in mock_client.publish.call_args_list
            if c[0][0] == "lemons/sdr/state/signal_power"
        ]
        # First call always goes through, rest are debounced
        assert len(signal_calls) < 20
        assert len(signal_calls) >= 1

    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_non_signal_power_not_debounced(self, MockClient):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        mock_client = MockClient.return_value
        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")
        bridge.start()

        for i in range(5):
            sm.update("freq", 146_520_000 + i)

        freq_calls = [
            c
            for c in mock_client.publish.call_args_list
            if c[0][0] == "lemons/sdr/state/freq"
        ]
        assert len(freq_calls) == 5


class TestMqttBridgeControlSubscription:
    """Test control command dispatch from MQTT."""

    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_subscribes_to_control_topic(self, MockClient):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        mock_client = MockClient.return_value
        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")
        bridge.start()

        bridge._on_connect(mock_client, None, None, MagicMock(), None)

        subscribe_calls = [c[0][0] for c in mock_client.subscribe.call_args_list]
        assert "lemons/sdr/control/#" in subscribe_calls
        assert "lemons/sdr/scan/#" in subscribe_calls

    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_control_message_dispatched(self, MockClient):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        mock_client = MockClient.return_value
        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")

        received = []
        sm.on_control(lambda a, v: received.append((a, v)))
        bridge.start()

        # Simulate incoming MQTT control message
        msg = MagicMock()
        msg.topic = "lemons/sdr/control/set_freq"
        msg.payload = b"146520000"
        bridge._on_message(mock_client, None, msg)

        assert received == [("set_freq", 146520000)]

    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_control_json_payload_parsed(self, MockClient):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        mock_client = MockClient.return_value
        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")

        received = []
        sm.on_control(lambda a, v: received.append((a, v)))
        bridge.start()

        msg = MagicMock()
        msg.topic = "lemons/sdr/control/set_config"
        msg.payload = json.dumps({"gain": 40, "ppm": 5}).encode()
        bridge._on_message(mock_client, None, msg)

        assert len(received) == 1
        assert received[0][0] == "set_config"
        assert received[0][1] == {"gain": 40, "ppm": 5}

    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_ignores_non_control_topics(self, MockClient):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        mock_client = MockClient.return_value
        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")

        received = []
        sm.on_control(lambda a, v: received.append((a, v)))
        bridge.start()

        msg = MagicMock()
        msg.topic = "lemons/sdr/state/freq"
        msg.payload = b"146520000"
        bridge._on_message(mock_client, None, msg)

        assert received == []


class TestMqttBridgeLifecycle:
    """Test start/stop lifecycle."""

    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_start_connects_and_loops(self, MockClient):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        mock_client = MockClient.return_value
        sm = StateManager()
        bridge = MqttBridge(sm, broker="mybroker", port=1884)
        bridge.start()

        mock_client.connect.assert_called_once_with("mybroker", 1884)
        mock_client.loop_start.assert_called_once()

    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_stop_disconnects(self, MockClient):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        mock_client = MockClient.return_value
        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost")
        bridge.start()
        bridge.stop()

        mock_client.loop_stop.assert_called_once()
        mock_client.disconnect.assert_called_once()

    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_stop_without_start_is_safe(self, MockClient):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost")
        bridge.stop()  # Should not raise

    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_double_start_is_safe(self, MockClient):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        mock_client = MockClient.return_value
        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost")
        bridge.start()
        bridge.start()

        # connect should only be called once
        assert mock_client.connect.call_count == 1


class TestMqttBridgeScanRouting:
    """Test that scan MQTT messages are routed correctly."""

    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_scan_start_triggers_start_scan(self, MockClient):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        mock_client = MockClient.return_value
        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")
        bridge.start()
        bridge._start_scan = MagicMock()

        config = {"mode": "active", "start_hz": 144e6, "end_hz": 148e6, "step_hz": 25e3}
        msg = MagicMock()
        msg.topic = "lemons/sdr/scan/start"
        msg.payload = json.dumps(config).encode()
        bridge._on_message(mock_client, None, msg)

        bridge._start_scan.assert_called_once_with(config)

    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_scan_cancel_triggers_cancel(self, MockClient):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        mock_client = MockClient.return_value
        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")
        bridge.start()
        bridge._cancel_scan = MagicMock()

        msg = MagicMock()
        msg.topic = "lemons/sdr/scan/cancel"
        msg.payload = b"cancel"
        bridge._on_message(mock_client, None, msg)

        bridge._cancel_scan.assert_called_once()

    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_invalid_scan_payload_publishes_error(self, MockClient):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        mock_client = MockClient.return_value
        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")
        bridge.start()

        msg = MagicMock()
        msg.topic = "lemons/sdr/scan/start"
        msg.payload = b"not valid json {"
        bridge._on_message(mock_client, None, msg)

        mock_client.publish.assert_any_call(
            "lemons/sdr/scan/status", "error", retain=False
        )

    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_scan_messages_dont_dispatch_control(self, MockClient):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        mock_client = MockClient.return_value
        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")

        received = []
        sm.on_control(lambda a, v: received.append((a, v)))
        bridge.start()
        bridge._start_scan = MagicMock()

        config = {"mode": "active", "start_hz": 144e6, "end_hz": 148e6, "step_hz": 25e3}
        msg = MagicMock()
        msg.topic = "lemons/sdr/scan/start"
        msg.payload = json.dumps(config).encode()
        bridge._on_message(mock_client, None, msg)

        assert received == []


class TestMqttBridgeScanValidation:
    """Test scan config validation."""

    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_unknown_mode_publishes_error(self, MockClient):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        mock_client = MockClient.return_value
        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")
        bridge.start()

        config = {
            "mode": "unknown",
            "start_hz": 144e6,
            "end_hz": 148e6,
            "step_hz": 25e3,
        }
        msg = MagicMock()
        msg.topic = "lemons/sdr/scan/start"
        msg.payload = json.dumps(config).encode()
        bridge._on_message(mock_client, None, msg)

        mock_client.publish.assert_any_call(
            "lemons/sdr/scan/status", "error", retain=False
        )

    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_missing_fields_publishes_error(self, MockClient):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        mock_client = MockClient.return_value
        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")
        bridge.start()

        config = {"mode": "active", "start_hz": 144e6}
        msg = MagicMock()
        msg.topic = "lemons/sdr/scan/start"
        msg.payload = json.dumps(config).encode()
        bridge._on_message(mock_client, None, msg)

        mock_client.publish.assert_any_call(
            "lemons/sdr/scan/status", "error", retain=False
        )

    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_duplicate_start_ignored(self, MockClient):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        mock_client = MockClient.return_value
        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")
        bridge.start()

        alive_thread = MagicMock()
        alive_thread.is_alive.return_value = True
        bridge._scan_thread = alive_thread

        config = {"mode": "active", "start_hz": 144e6, "end_hz": 148e6, "step_hz": 25e3}
        bridge._start_scan(config)

        scan_status_calls = [
            c
            for c in mock_client.publish.call_args_list
            if c[0][0] == "lemons/sdr/scan/status"
        ]
        assert len(scan_status_calls) == 0


class TestMqttBridgeScanExecution:
    """Test scan execution in background thread."""

    @patch("vtms_sdr.mqtt_bridge.SDRDevice")
    @patch("vtms_sdr.mqtt_bridge.FrequencyScanner")
    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_active_scan_publishes_results(self, MockClient, MockScanner, MockSDR):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager
        from vtms_sdr.scanner import ScanReport, ScanResult

        mock_client = MockClient.return_value
        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")
        bridge.start()

        report = ScanReport(
            mode="active",
            start_hz=144_000_000,
            end_hz=148_000_000,
            step_hz=25_000,
            threshold_db=-30.0,
            duration_sec=5.0,
            results=[
                ScanResult(frequency_hz=144_000_000, power_db=-20.0, active=True),
                ScanResult(frequency_hz=144_025_000, power_db=-45.0, active=False),
            ],
            scan_passes=1,
        )
        mock_scanner_inst = MockScanner.return_value
        mock_scanner_inst.scan_active.return_value = report

        config = {
            "mode": "active",
            "start_hz": 144_000_000,
            "end_hz": 148_000_000,
            "step_hz": 25_000,
            "threshold_db": -30.0,
        }
        bridge._start_scan(config)

        # Grab thread ref before the finally block can clear it
        thread = bridge._scan_thread
        if thread is not None:
            thread.join(timeout=5.0)

        published = {c[0][0]: c[0][1] for c in mock_client.publish.call_args_list}
        assert "lemons/sdr/scan/status" in published
        assert "lemons/sdr/scan/results" in published

        results = json.loads(published["lemons/sdr/scan/results"])
        assert len(results) == 2
        assert results[0]["frequency_hz"] == 144_000_000
        assert results[0]["active"] is True
        assert results[1]["active"] is False

    @patch("vtms_sdr.mqtt_bridge.SDRDevice")
    @patch("vtms_sdr.mqtt_bridge.FrequencyScanner")
    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_clear_scan_passes_duration(self, MockClient, MockScanner, MockSDR):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager
        from vtms_sdr.scanner import ScanReport

        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")
        bridge.start()

        report = ScanReport(
            mode="clear",
            start_hz=462_000_000,
            end_hz=467_000_000,
            step_hz=12_500,
            threshold_db=-30.0,
            duration_sec=60.0,
        )
        mock_scanner_inst = MockScanner.return_value
        mock_scanner_inst.scan_clear.return_value = report

        config = {
            "mode": "clear",
            "start_hz": 462_000_000,
            "end_hz": 467_000_000,
            "step_hz": 12_500,
            "duration_sec": 60.0,
        }
        bridge._start_scan(config)
        thread = bridge._scan_thread
        if thread is not None:
            thread.join(timeout=5.0)

        mock_scanner_inst.scan_clear.assert_called_once_with(
            462_000_000, 467_000_000, 12_500, duration_sec=60.0
        )

    @patch("vtms_sdr.mqtt_bridge.SDRDevice")
    @patch("vtms_sdr.mqtt_bridge.FrequencyScanner")
    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_recommend_scan_returns_scored_results(
        self, MockClient, MockScanner, MockSDR
    ):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager
        from vtms_sdr.scanner import ScanReport, ScanResult

        mock_client = MockClient.return_value
        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")
        bridge.start()

        report = ScanReport(
            mode="recommend",
            start_hz=462_000_000,
            end_hz=462_050_000,
            step_hz=12_500,
            threshold_db=-30.0,
            duration_sec=60.0,
            scan_passes=3,
            results=[
                ScanResult(
                    frequency_hz=462_000_000,
                    power_db=-50.0,
                    active=False,
                    active_count=0,
                    total_passes=3,
                ),
                ScanResult(
                    frequency_hz=462_012_500,
                    power_db=-20.0,
                    active=True,
                    active_count=2,
                    total_passes=3,
                ),
            ],
        )
        mock_scanner_inst = MockScanner.return_value
        mock_scanner_inst.scan_recommend.return_value = report

        config = {
            "mode": "recommend",
            "start_hz": 462_000_000,
            "end_hz": 462_050_000,
            "step_hz": 12_500,
            "duration_sec": 60.0,
        }
        bridge._start_scan(config)
        thread = bridge._scan_thread
        if thread is not None:
            thread.join(timeout=5.0)

        results_call = [
            c
            for c in mock_client.publish.call_args_list
            if c[0][0] == "lemons/sdr/scan/results"
        ]
        assert len(results_call) == 1
        results = json.loads(results_call[0][0][1])

        assert any("score" in r for r in results)
        assert any("status" in r for r in results)

    @patch("vtms_sdr.mqtt_bridge.SDRDevice")
    @patch("vtms_sdr.mqtt_bridge.FrequencyScanner")
    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_scan_status_lifecycle(self, MockClient, MockScanner, MockSDR):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager
        from vtms_sdr.scanner import ScanReport

        mock_client = MockClient.return_value
        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")
        bridge.start()

        report = ScanReport(
            mode="active",
            start_hz=144_000_000,
            end_hz=144_050_000,
            step_hz=25_000,
            threshold_db=-30.0,
            duration_sec=1.0,
        )
        MockScanner.return_value.scan_active.return_value = report

        config = {
            "mode": "active",
            "start_hz": 144_000_000,
            "end_hz": 144_050_000,
            "step_hz": 25_000,
        }
        bridge._start_scan(config)
        thread = bridge._scan_thread
        if thread is not None:
            thread.join(timeout=5.0)

        status_calls = [
            c[0][1]
            for c in mock_client.publish.call_args_list
            if c[0][0] == "lemons/sdr/scan/status"
        ]
        assert "scanning" in status_calls
        assert "complete" in status_calls

    @patch("vtms_sdr.mqtt_bridge.SDRDevice")
    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_sdr_open_failure_publishes_error(self, MockClient, MockSDR):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        mock_client = MockClient.return_value
        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")
        bridge.start()

        MockSDR.return_value.open.side_effect = RuntimeError("device busy")

        config = {
            "mode": "active",
            "start_hz": 144_000_000,
            "end_hz": 148_000_000,
            "step_hz": 25_000,
        }
        bridge._start_scan(config)
        thread = bridge._scan_thread
        if thread is not None:
            thread.join(timeout=5.0)

        status_calls = [
            c[0][1]
            for c in mock_client.publish.call_args_list
            if c[0][0] == "lemons/sdr/scan/status"
        ]
        assert "error" in status_calls

    @patch("vtms_sdr.mqtt_bridge.SDRDevice")
    @patch("vtms_sdr.mqtt_bridge.FrequencyScanner")
    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_scan_exception_publishes_error(self, MockClient, MockScanner, MockSDR):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        mock_client = MockClient.return_value
        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")
        bridge.start()

        MockScanner.return_value.scan_active.side_effect = RuntimeError("boom")

        config = {
            "mode": "active",
            "start_hz": 144_000_000,
            "end_hz": 148_000_000,
            "step_hz": 25_000,
        }
        bridge._start_scan(config)
        thread = bridge._scan_thread
        if thread is not None:
            thread.join(timeout=5.0)

        status_calls = [
            c[0][1]
            for c in mock_client.publish.call_args_list
            if c[0][0] == "lemons/sdr/scan/status"
        ]
        assert "error" in status_calls

    @patch("vtms_sdr.mqtt_bridge.SDRDevice")
    @patch("vtms_sdr.mqtt_bridge.FrequencyScanner")
    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_scan_cleans_up_thread_state(self, MockClient, MockScanner, MockSDR):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager
        from vtms_sdr.scanner import ScanReport

        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")
        bridge.start()

        MockScanner.return_value.scan_active.return_value = ScanReport(
            mode="active",
            start_hz=144_000_000,
            end_hz=144_050_000,
            step_hz=25_000,
            threshold_db=-30.0,
            duration_sec=1.0,
        )

        config = {
            "mode": "active",
            "start_hz": 144_000_000,
            "end_hz": 144_050_000,
            "step_hz": 25_000,
        }
        bridge._start_scan(config)
        thread = bridge._scan_thread
        if thread is not None:
            thread.join(timeout=5.0)

        assert bridge._scan_thread is None
        assert bridge._scan_scanner is None

    @patch("vtms_sdr.mqtt_bridge.SDRDevice")
    @patch("vtms_sdr.mqtt_bridge.FrequencyScanner")
    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_scan_results_not_retained(self, MockClient, MockScanner, MockSDR):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager
        from vtms_sdr.scanner import ScanReport, ScanResult

        mock_client = MockClient.return_value
        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")
        bridge.start()

        MockScanner.return_value.scan_active.return_value = ScanReport(
            mode="active",
            start_hz=144_000_000,
            end_hz=144_025_000,
            step_hz=25_000,
            threshold_db=-30.0,
            duration_sec=1.0,
            results=[ScanResult(frequency_hz=144_000_000, power_db=-20.0, active=True)],
        )

        config = {
            "mode": "active",
            "start_hz": 144_000_000,
            "end_hz": 144_025_000,
            "step_hz": 25_000,
        }
        bridge._start_scan(config)
        thread = bridge._scan_thread
        if thread is not None:
            thread.join(timeout=5.0)

        scan_publishes = [
            c
            for c in mock_client.publish.call_args_list
            if c[0][0].startswith("lemons/sdr/scan/")
        ]
        for c in scan_publishes:
            assert c[1].get("retain", c[0][2] if len(c[0]) > 2 else None) is False


class TestMqttBridgeScanCancel:
    """Test scan cancellation."""

    @patch("vtms_sdr.mqtt_bridge.SDRDevice")
    @patch("vtms_sdr.mqtt_bridge.FrequencyScanner")
    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_cancel_sets_scanner_stopped(self, MockClient, MockScanner, MockSDR):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")
        bridge.start()

        mock_scanner = MagicMock()
        mock_scanner._stopped = False
        bridge._scan_scanner = mock_scanner
        bridge._scan_thread = MagicMock()
        bridge._scan_thread.is_alive.return_value = False

        bridge._cancel_scan()

        assert mock_scanner._stopped is True

    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_cancel_publishes_idle(self, MockClient):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        mock_client = MockClient.return_value
        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")
        bridge.start()

        bridge._cancel_scan()

        mock_client.publish.assert_any_call(
            "lemons/sdr/scan/status", "idle", retain=False
        )

    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_cancel_without_active_scan_is_safe(self, MockClient):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")
        bridge.start()

        bridge._cancel_scan()


class TestMqttBridgeStopCancelsScan:
    """Test that stopping the bridge cancels active scans."""

    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_stop_cancels_running_scan(self, MockClient):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.state import StateManager

        sm = StateManager()
        bridge = MqttBridge(sm, broker="localhost", prefix="lemons/")
        bridge.start()

        mock_scanner = MagicMock()
        mock_scanner._stopped = False
        bridge._scan_scanner = mock_scanner
        mock_thread = MagicMock()
        mock_thread.is_alive.return_value = False
        bridge._scan_thread = mock_thread

        bridge.stop()

        assert mock_scanner._stopped is True


class TestScanResultFormatting:
    """Test _scan_result_to_dict and _channel_score_to_dict helpers."""

    def test_scan_result_to_dict_basic(self):
        from vtms_sdr.mqtt_bridge import _scan_result_to_dict
        from vtms_sdr.scanner import ScanResult

        r = ScanResult(frequency_hz=146_520_000, power_db=-25.0, active=True)
        d = _scan_result_to_dict(r)

        assert d["frequency_hz"] == 146_520_000
        assert d["power_db"] == -25.0
        assert d["active"] is True
        assert "frequency_str" in d
        assert "active_count" not in d

    def test_scan_result_to_dict_with_passes(self):
        from vtms_sdr.mqtt_bridge import _scan_result_to_dict
        from vtms_sdr.scanner import ScanResult

        r = ScanResult(
            frequency_hz=146_520_000,
            power_db=-25.0,
            active=True,
            active_count=3,
            total_passes=5,
        )
        d = _scan_result_to_dict(r)

        assert d["active_count"] == 3
        assert d["total_passes"] == 5

    def test_channel_score_to_dict(self):
        from vtms_sdr.mqtt_bridge import _channel_score_to_dict
        from vtms_sdr.scanner import ChannelScore

        s = ChannelScore(
            frequency_hz=462_000_000,
            max_power_db=-50.0,
            active_ratio=0.0,
            score=95.0,
        )
        d = _channel_score_to_dict(s)

        assert d["frequency_hz"] == 462_000_000
        assert d["power_db"] == -50.0
        assert d["score"] == 95.0
        assert d["status"] == "CLEAR"
        assert d["active"] is False

    def test_channel_score_active(self):
        from vtms_sdr.mqtt_bridge import _channel_score_to_dict
        from vtms_sdr.scanner import ChannelScore

        s = ChannelScore(
            frequency_hz=462_000_000,
            max_power_db=-10.0,
            active_ratio=0.8,
            score=15.0,
        )
        d = _channel_score_to_dict(s)

        assert d["active"] is True
        assert d["status"] == "BUSY"


class TestMqttBridgeFormatResults:
    """Test _format_results static method."""

    def test_active_mode_returns_scan_results(self):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.scanner import ScanReport, ScanResult

        report = ScanReport(
            mode="active",
            start_hz=144_000_000,
            end_hz=144_050_000,
            step_hz=25_000,
            threshold_db=-30.0,
            duration_sec=1.0,
            results=[
                ScanResult(frequency_hz=144_000_000, power_db=-20.0, active=True),
                ScanResult(frequency_hz=144_025_000, power_db=-45.0, active=False),
            ],
        )
        results = MqttBridge._format_results(report)

        assert len(results) == 2
        assert all("frequency_hz" in r for r in results)
        assert "score" not in results[0]

    def test_recommend_mode_returns_scored_results(self):
        from vtms_sdr.mqtt_bridge import MqttBridge
        from vtms_sdr.scanner import ScanReport, ScanResult

        report = ScanReport(
            mode="recommend",
            start_hz=462_000_000,
            end_hz=462_050_000,
            step_hz=12_500,
            threshold_db=-30.0,
            duration_sec=60.0,
            scan_passes=3,
            results=[
                ScanResult(
                    frequency_hz=462_000_000,
                    power_db=-50.0,
                    active=False,
                    active_count=0,
                    total_passes=3,
                ),
                ScanResult(
                    frequency_hz=462_012_500,
                    power_db=-20.0,
                    active=True,
                    active_count=2,
                    total_passes=3,
                ),
            ],
        )
        results = MqttBridge._format_results(report)

        assert len(results) == 2
        assert all("score" in r for r in results)
        assert all("status" in r for r in results)
