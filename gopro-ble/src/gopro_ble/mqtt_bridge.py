"""MQTT bridge for GoPro BLE status and commands."""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass, field, asdict
from typing import Callable

import paho.mqtt.client as mqtt

log = logging.getLogger(__name__)


@dataclass
class GoProStatus:
    connected: bool = False
    battery: int | None = None
    recording: bool = False
    preset: str = "video"
    storage_gb: float | None = None
    stream_active: bool = False


class MqttBridge:
    """Bridges GoPro BLE state to/from MQTT."""

    def __init__(
        self,
        broker: str,
        port: int = 1883,
        prefix: str = "lemons/gopro/",
    ) -> None:
        self.prefix = prefix
        self._client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
        self._client.on_connect = self._on_connect
        self._client.on_message = self._on_message
        self._broker = broker
        self._port = port
        self._cmd_handlers: dict[str, Callable[[str], None]] = {}

    def connect(self) -> None:
        self._client.connect(self._broker, self._port)
        self._client.loop_start()

    def disconnect(self) -> None:
        self._client.loop_stop()
        self._client.disconnect()

    def publish_status(self, status: GoProStatus) -> None:
        payload = json.dumps(asdict(status))
        self._client.publish(f"{self.prefix}status", payload, retain=True)

    def publish_stream(
        self, active: bool, resolution: str = "", bitrate: int = 0
    ) -> None:
        payload = json.dumps(
            {"active": active, "resolution": resolution, "bitrate": bitrate}
        )
        self._client.publish(f"{self.prefix}stream", payload, retain=True)

    def on_command(self, cmd: str, handler: Callable[[str], None]) -> None:
        """Register a handler for lemons/gopro/cmd/<cmd>."""
        self._cmd_handlers[cmd] = handler

    def _on_connect(
        self,
        client: mqtt.Client,
        _ud: object,
        _flags: object,
        rc: mqtt.ReasonCode,
        _props: object = None,
    ) -> None:
        if rc.is_failure:
            log.error("MQTT connection failed (rc=%s)", rc)
            return
        log.info("MQTT connected (rc=%s)", rc)
        client.subscribe(f"{self.prefix}cmd/#")

    def _on_message(
        self, _client: mqtt.Client, _ud: object, msg: mqtt.MQTTMessage
    ) -> None:
        # Extract command name from topic: lemons/gopro/cmd/shutter -> shutter
        parts = msg.topic.removeprefix(self.prefix).split("/")
        if len(parts) >= 2 and parts[0] == "cmd":
            cmd = parts[1]
            payload = msg.payload.decode("utf-8", errors="replace")
            handler = self._cmd_handlers.get(cmd)
            if handler:
                log.info("Command received: %s = %s", cmd, payload)
                try:
                    handler(payload)
                except Exception:
                    log.exception("Command handler failed: %s", cmd)
            else:
                log.warning("Unknown command: %s", cmd)
