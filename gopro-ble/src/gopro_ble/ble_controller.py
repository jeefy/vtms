"""GoPro BLE controller using open-gopro SDK."""

from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass

from open_gopro import WirelessGoPro
from open_gopro.models.constants import StatusId
from open_gopro.models.response import GoProResp

log = logging.getLogger(__name__)


@dataclass
class StreamConfig:
    rtmp_url: str = "rtmp://10.42.0.1:1935/live"
    resolution: str = "480"
    bitrate: int = 2_000_000


class BleController:
    """Manages BLE connection and control of a GoPro camera."""

    def __init__(self, target: str | None = None) -> None:
        self._target = target  # GoPro serial or None for scan
        self._gopro: WirelessGoPro | None = None

    async def connect(self) -> None:
        """Connect to GoPro via BLE. Blocks until connected."""
        log.info("Connecting to GoPro via BLE (target=%s)...", self._target)
        self._gopro = WirelessGoPro(target=self._target, enable_wifi=False)
        await self._gopro.open()
        log.info("BLE connected to %s", self._gopro.identifier)

    async def disconnect(self) -> None:
        if self._gopro:
            await self._gopro.close()
            self._gopro = None

    @property
    def is_connected(self) -> bool:
        return self._gopro is not None and self._gopro.is_ble_connected

    async def provision_wifi(self, ssid: str, password: str) -> None:
        """Tell GoPro to join an external WiFi AP (STA mode)."""
        if not self._gopro:
            raise RuntimeError("Not connected")
        log.info("Provisioning WiFi STA: ssid=%s", ssid)
        await self._gopro.connect_to_access_point(ssid, password)
        log.info("GoPro connected to WiFi AP: %s", ssid)

    async def start_livestream(self, config: StreamConfig) -> None:
        """Configure and start RTMP livestream."""
        if not self._gopro:
            raise RuntimeError("Not connected")
        log.info("Starting RTMP livestream to %s", config.rtmp_url)
        await self._gopro.set_livestream_mode(
            url=config.rtmp_url,
            minimum_bitrate=800_000,
            maximum_bitrate=config.bitrate,
            starting_bitrate=config.bitrate,
        )
        await self._gopro.ble_command.set_shutter(shutter=True)
        log.info("Livestream started")

    async def stop_livestream(self) -> None:
        if not self._gopro:
            return
        log.info("Stopping livestream")
        await self._gopro.ble_command.set_shutter(shutter=False)

    async def shutter(self, action: str) -> None:
        """Start or stop recording."""
        if not self._gopro:
            raise RuntimeError("Not connected")
        if action == "start":
            await self._gopro.ble_command.set_shutter(shutter=True)
        else:
            await self._gopro.ble_command.set_shutter(shutter=False)

    async def get_status(self) -> dict:
        """Read camera status via BLE."""
        if not self._gopro:
            return {}
        status = await self._gopro.ble_status.get_all()
        return {
            "battery": status.get(StatusId.INTERNAL_BATTERY_PERCENTAGE, None),
            "recording": status.get(StatusId.ENCODING, False),
            "preset_group": status.get(StatusId.PRESET_GROUP, 1000),
            "storage_remaining": status.get(StatusId.SD_CARD_REMAINING, None),
        }
