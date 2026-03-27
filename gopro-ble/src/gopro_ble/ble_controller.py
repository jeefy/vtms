"""GoPro BLE controller using open-gopro SDK."""

from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass
from re import Pattern

import bleak
from bleak import BleakScanner
from open_gopro import WirelessGoPro
from open_gopro.models.constants import StatusId

log = logging.getLogger(__name__)

# Open GoPro BLE service UUID (the real control endpoint)
GOPRO_FEA6_UUID = "0000fea6-0000-1000-8000-00805f9b34fb"


@dataclass
class StreamConfig:
    rtmp_url: str = "rtmp://10.42.0.1:1935/live"
    resolution: str = "480"
    bitrate: int = 2_000_000


async def scan_for_gopro(
    address: str | None = None,
    timeout: float = 15.0,
) -> bleak.BleakDevice:
    """Find the GoPro's Open GoPro BLE endpoint by service UUID.

    The GoPro advertises on UUID 0xFEA6 for the Open GoPro API, but does NOT
    include a name in the advertisement.  The SDK's built-in scan expects to
    match a name regex (``GoPro XXXX`` or ``.*<serial>``), so it will never
    find the nameless 0xFEA6 advertiser.  This function bypasses that by
    scanning directly for the service UUID and optionally matching a specific
    BLE address.

    Args:
        address: Optional BLE MAC address to match exactly. If None, returns
                 the first device advertising 0xFEA6.
        timeout: How long to scan in seconds.

    Returns:
        The discovered BleakDevice.

    Raises:
        RuntimeError: If no matching device is found within the timeout.
    """
    found: asyncio.Event = asyncio.Event()
    result: list[bleak.BleakDevice] = []

    def _callback(device: bleak.BleakDevice, adv: bleak.AdvertisementData) -> None:
        if GOPRO_FEA6_UUID not in [u.lower() for u in adv.service_uuids]:
            return
        if address and device.address.upper() != address.upper():
            return
        log.info(
            "Found GoPro FEA6 endpoint: %s (name=%r, mfr=%s)",
            device.address,
            adv.local_name,
            adv.manufacturer_data,
        )
        result.append(device)
        found.set()

    log.info(
        "Scanning for GoPro 0xFEA6 service (address=%s, timeout=%.0fs)...",
        address or "any",
        timeout,
    )
    async with BleakScanner(
        detection_callback=_callback,
        service_uuids=[GOPRO_FEA6_UUID],
    ):
        try:
            await asyncio.wait_for(found.wait(), timeout)
        except asyncio.TimeoutError:
            pass

    if not result:
        raise RuntimeError(
            f"No GoPro FEA6 device found (address={address}) after {timeout}s"
        )
    return result[0]


class BleController:
    """Manages BLE connection and control of a GoPro camera."""

    def __init__(
        self,
        target: str | None = None,
        address: str | None = None,
    ) -> None:
        self._target = target  # GoPro serial suffix (e.g. "1410")
        self._address = address  # Optional exact BLE MAC address
        self._gopro: WirelessGoPro | None = None

    async def connect(self) -> None:
        """Connect to GoPro via BLE.

        1. Pre-scan for the GoPro's 0xFEA6 service UUID using Bleak directly.
        2. Construct a WirelessGoPro and inject the discovered BleakDevice into
           the SDK's internal BleClient so it skips its own (broken) name scan.
        3. Call ``open()`` which will now skip scanning and proceed to connect,
           pair, and discover GATT characteristics.
        """
        log.info(
            "Connecting to GoPro via BLE (target=%s, address=%s)...",
            self._target,
            self._address,
        )

        # Step 1: find the actual BLE device by service UUID
        device = await scan_for_gopro(address=self._address)
        log.info("Pre-scan found device: %s", device)

        # Step 2: construct SDK instance (target is needed for the regex but
        # we will override _target on the internal BleClient)
        self._gopro = WirelessGoPro(target=self._target, enable_wifi=False)

        # Step 3: inject the pre-scanned device into the BleClient so it
        # skips the regex-based scan.  BleClient.open() checks:
        #   if isinstance(self._target, Pattern) -> scan
        #   else -> use self._target as-is (BleDevice)
        ble_client = self._gopro._ble  # noqa: SLF001
        if isinstance(ble_client._target, Pattern):  # noqa: SLF001
            log.info("Injecting pre-scanned device into SDK BleClient")
            ble_client._target = device  # noqa: SLF001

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
