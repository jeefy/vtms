"""Entry point for the gopro-ble service."""

from __future__ import annotations

import asyncio
import logging
import os
import signal
import sys
from concurrent.futures import Future

from .ble_controller import BleController, StreamConfig
from .mqtt_bridge import MqttBridge, GoProStatus

log = logging.getLogger(__name__)

# Named constants for GoPro preset group IDs
PRESET_GROUP_VIDEO = 1000
PRESET_GROUP_PHOTO = 1001
PRESET_GROUP_TIMELAPSE = 1002


def _dispatch_async(coro: object, loop: asyncio.AbstractEventLoop) -> None:
    """Schedule a coroutine on the event loop and log any exceptions."""
    future = asyncio.run_coroutine_threadsafe(coro, loop)
    future.add_done_callback(
        lambda f: (
            log.error("Command failed: %s", f.exception()) if f.exception() else None
        )
    )


def main() -> None:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )

    mqtt_broker = os.environ.get("MQTT_SERVER", "192.168.50.24")
    mqtt_port = int(os.environ.get("MQTT_PORT", "1883"))
    hotspot_ssid = os.environ.get("HOTSPOT_SSID", "vtms")
    hotspot_password = os.environ.get("HOTSPOT_PASSWORD", "")
    rtmp_url = os.environ.get("RTMP_URL", "rtmp://10.42.0.1:1935/live")
    gopro_target = os.environ.get("GOPRO_TARGET", None)
    gopro_address = os.environ.get("GOPRO_ADDRESS", None)
    poll_interval = int(os.environ.get("POLL_INTERVAL", "5"))

    bridge = MqttBridge(broker=mqtt_broker, port=mqtt_port)
    controller = BleController(target=gopro_target, address=gopro_address)
    stream_config = StreamConfig(rtmp_url=rtmp_url)

    asyncio.run(
        run(
            controller,
            bridge,
            stream_config,
            hotspot_ssid,
            hotspot_password,
            poll_interval,
        )
    )


async def run(
    controller: BleController,
    bridge: MqttBridge,
    stream_config: StreamConfig,
    ssid: str,
    password: str,
    poll_interval: int,
) -> None:
    """Main async loop: connect BLE, provision WiFi, start stream, poll status."""
    try:
        bridge.connect()
    except Exception:
        log.exception("MQTT connection failed, will retry in background")
        mqtt_backoff = 1.0
        while True:
            await asyncio.sleep(mqtt_backoff)
            try:
                bridge.connect()
                break
            except Exception:
                log.exception("MQTT retry failed, next attempt in %.0fs", mqtt_backoff)
                mqtt_backoff = min(mqtt_backoff * 2, 30.0)

    stop_event = asyncio.Event()

    loop = asyncio.get_running_loop()
    for sig in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(sig, stop_event.set)

    # Register MQTT command handlers
    bridge.on_command(
        "shutter",
        lambda action: _dispatch_async(controller.shutter(action), loop),
    )
    bridge.on_command(
        "stream",
        lambda action: _dispatch_async(
            _handle_stream_cmd(controller, bridge, stream_config, action), loop
        ),
    )

    backoff = 1.0
    while not stop_event.is_set():
        try:
            await controller.connect()
            backoff = 1.0

            # Provision WiFi STA
            if ssid and password:
                await controller.provision_wifi(ssid, password)
                await asyncio.sleep(5)  # Wait for WiFi to establish

            # Start livestream
            await controller.start_livestream(stream_config)
            bridge.publish_stream(active=True, resolution=stream_config.resolution)

            # Status polling loop
            while not stop_event.is_set() and controller.is_connected:
                try:
                    raw = await controller.get_status()
                    status = GoProStatus(
                        connected=True,
                        battery=raw.get("battery"),
                        recording=bool(raw.get("recording", False)),
                        preset=_detect_preset(raw.get("preset_group", 1000)),
                        storage_gb=_calc_storage_gb(raw.get("storage_remaining")),
                        stream_active=True,  # TODO: check actual stream status from GoPro
                    )
                    bridge.publish_status(status)
                except Exception:
                    log.exception("Status poll failed")

                await asyncio.sleep(poll_interval)

        except Exception:
            log.exception("BLE connection failed, retrying in %.0fs", backoff)
            bridge.publish_status(GoProStatus(connected=False))
            bridge.publish_stream(active=False)
            await asyncio.sleep(backoff)
            backoff = min(backoff * 2, 30.0)

    # Cleanup
    await controller.disconnect()
    bridge.publish_status(GoProStatus(connected=False))
    bridge.publish_stream(active=False)
    bridge.disconnect()
    log.info("Shutdown complete")


async def _handle_stream_cmd(
    controller: BleController,
    bridge: MqttBridge,
    config: StreamConfig,
    action: str,
) -> None:
    if action == "start":
        await controller.start_livestream(config)
        bridge.publish_stream(active=True)
    elif action == "stop":
        await controller.stop_livestream()
        bridge.publish_stream(active=False)
    else:
        log.warning("Unknown stream command: %s", action)


def _detect_preset(group_id: int | None) -> str:
    if group_id == PRESET_GROUP_PHOTO:
        return "photo"
    if group_id == PRESET_GROUP_TIMELAPSE:
        return "timelapse"
    return "video"


def _calc_storage_gb(remaining_kb: int | None) -> float | None:
    if remaining_kb is None:
        return None
    return round(remaining_kb / (1024 * 1024), 1)
