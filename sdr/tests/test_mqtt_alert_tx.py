"""Tests for MQTT alert TX integration."""

import json
import time
from unittest.mock import MagicMock, patch

from vtms_sdr.mqtt_bridge import MqttBridge
from vtms_sdr.state import StateManager


class TestMqttBridgeAlertTx:
    def _make_bridge(self, alert_tx=None):
        sm = StateManager()
        bridge = MqttBridge(
            sm, broker="localhost", alert_tx=alert_tx,
        )
        return bridge, sm

    def test_accepts_alert_tx_param(self):
        tx = MagicMock()
        bridge, _ = self._make_bridge(alert_tx=tx)
        assert bridge._alert_tx is tx

    def test_alert_tx_none_by_default(self):
        bridge, _ = self._make_bridge()
        assert bridge._alert_tx is None

    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_subscribes_to_alert_topic(self, mock_mqtt_cls):
        tx = MagicMock()
        bridge, _ = self._make_bridge(alert_tx=tx)

        mock_client = MagicMock()
        bridge._client = mock_client

        bridge._on_connect(mock_client, None, None, 0, None)

        topics = [call[0][0] for call in mock_client.subscribe.call_args_list]
        assert "lemons/alert/tx" in topics

    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_no_alert_subscription_without_tx(self, mock_mqtt_cls):
        bridge, _ = self._make_bridge(alert_tx=None)

        mock_client = MagicMock()
        bridge._client = mock_client

        bridge._on_connect(mock_client, None, None, 0, None)

        topics = [call[0][0] for call in mock_client.subscribe.call_args_list]
        assert "lemons/alert/tx" not in topics

    def test_handle_alert_tx_calls_speak(self):
        tx = MagicMock()
        tx.speak.return_value = True
        bridge, _ = self._make_bridge(alert_tx=tx)

        msg = MagicMock()
        msg.topic = "lemons/alert/tx"
        msg.payload = json.dumps({"text": "Low Oil Pressure", "alert_type": "oil"}).encode()

        bridge._handle_alert_tx(msg)

        time.sleep(0.2)
        tx.speak.assert_called_once_with("Low Oil Pressure", "oil")

    def test_handle_alert_tx_ignores_empty_text(self):
        tx = MagicMock()
        bridge, _ = self._make_bridge(alert_tx=tx)

        msg = MagicMock()
        msg.topic = "lemons/alert/tx"
        msg.payload = json.dumps({"text": "", "alert_type": "oil"}).encode()

        bridge._handle_alert_tx(msg)

        time.sleep(0.2)
        tx.speak.assert_not_called()

    def test_handle_alert_tx_none_is_noop(self):
        bridge, _ = self._make_bridge(alert_tx=None)
        msg = MagicMock()
        msg.topic = "lemons/alert/tx"
        msg.payload = b'{"text": "test"}'
        bridge._handle_alert_tx(msg)  # should not raise

    def test_routes_alert_tx_message(self):
        tx = MagicMock()
        tx.speak.return_value = True
        bridge, _ = self._make_bridge(alert_tx=tx)
        bridge._client = MagicMock()

        msg = MagicMock()
        msg.topic = "lemons/alert/tx"
        msg.payload = json.dumps({"text": "test"}).encode()

        bridge._on_message(None, None, msg)

        time.sleep(0.2)
        tx.speak.assert_called_once()
