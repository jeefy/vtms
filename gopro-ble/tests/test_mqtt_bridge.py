"""Tests for the MQTT bridge module."""

import json
from unittest.mock import MagicMock, patch

import pytest

from gopro_ble.mqtt_bridge import MqttBridge, GoProStatus


@pytest.fixture
def bridge():
    with patch("gopro_ble.mqtt_bridge.mqtt.Client") as MockClient:
        instance = MockClient.return_value
        instance.connect = MagicMock()
        instance.loop_start = MagicMock()
        instance.loop_stop = MagicMock()
        instance.disconnect = MagicMock()
        instance.publish = MagicMock()
        instance.subscribe = MagicMock()
        b = MqttBridge(broker="localhost", port=1883)
        yield b, instance


def test_publish_status(bridge):
    b, client = bridge
    b.connect()
    status = GoProStatus(connected=True, battery=85, recording=True, preset="video")
    b.publish_status(status)
    client.publish.assert_called_once()
    topic, payload = client.publish.call_args[0][:2]
    assert topic == "lemons/gopro/status"
    data = json.loads(payload)
    assert data["connected"] is True
    assert data["battery"] == 85


def test_publish_stream(bridge):
    b, client = bridge
    b.connect()
    b.publish_stream(active=True, resolution="480")
    client.publish.assert_called_once()
    topic, payload = client.publish.call_args[0][:2]
    assert topic == "lemons/gopro/stream"
    data = json.loads(payload)
    assert data["active"] is True


def test_command_handler(bridge):
    b, client = bridge
    handler = MagicMock()
    b.on_command("shutter", handler)

    # Simulate message
    msg = MagicMock()
    msg.topic = "lemons/gopro/cmd/shutter"
    msg.payload = b"start"
    b._on_message(client, None, msg)

    handler.assert_called_once_with("start")
