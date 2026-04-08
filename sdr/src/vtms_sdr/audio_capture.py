"""ALSA audio capture for APRS-K1 PRO USB audio interface."""

from __future__ import annotations

import logging
from typing import Generator

import numpy as np
try:
    import sounddevice as sd
except OSError:
    # PortAudio not available - create a stub so module can be imported
    sd = None  # type: ignore[assignment]

logger = logging.getLogger(__name__)

__all__ = [
    "CAPTURE_BLOCK_SIZE",
    "CAPTURE_SAMPLE_RATE",
    "audio_rms_db",
    "capture_stream",
    "detect_k1pro",
]

_K1PRO_NAMES = (
    "APRS-K1",
    "K1 PRO",
    "C-Media",
    "USB Audio Device",
    "USB PnP Sound Device",
    "USB Audio",
)

CAPTURE_SAMPLE_RATE = 48000
CAPTURE_BLOCK_SIZE = 2400  # 50 ms at 48 kHz


def audio_rms_db(audio: np.ndarray) -> float:
    """Compute RMS level of audio in dBFS. Returns -100.0 for silence."""
    rms = float(np.sqrt(np.mean(audio**2)))
    if rms <= 0:
        return -100.0
    return float(20.0 * np.log10(rms))


def detect_k1pro() -> str | None:
    """Auto-detect APRS-K1 PRO USB audio device.

    Scans ALSA devices for known K1 PRO / C-Media name substrings.
    Returns the device name if found, None otherwise.
    """
    if sd is None:
        return None
    devices = sd.query_devices()
    for dev in devices:
        if dev["max_input_channels"] < 1:
            continue
        name = dev["name"]
        for substring in _K1PRO_NAMES:
            if substring.lower() in name.lower():
                logger.info("Detected K1 PRO: %s", name)
                return name
    return None


def capture_stream(
    device: str | int | None = None,
    block_size: int = CAPTURE_BLOCK_SIZE,
    sample_rate: int = CAPTURE_SAMPLE_RATE,
) -> Generator[np.ndarray, None, None]:
    """Yield float32 mono audio blocks from ALSA capture device.

    Args:
        device: ALSA device name, index, or None for auto-detect.
        block_size: Samples per block (default 2400 = 50 ms at 48 kHz).
        sample_rate: Capture sample rate (default 48000).

    Yields:
        float32 numpy arrays of shape (block_size,).

    Raises:
        RuntimeError: If no audio device found or capture fails.
    """
    if device is None:
        device = detect_k1pro()
        if device is None:
            raise RuntimeError(
                "No K1 PRO audio device detected. "
                "Use --alsa-device to specify manually."
            )

    try:
        stream = sd.InputStream(
            device=device,
            samplerate=sample_rate,
            blocksize=block_size,
            channels=1,
            dtype="float32",
        )
    except Exception as e:
        raise RuntimeError(
            f"Failed to open capture device '{device}': {e}"
        ) from e

    with stream:
        logger.info(
            "Capturing from '%s' at %d Hz, %d samples/block",
            device, sample_rate, block_size,
        )
        while True:
            try:
                data, overflowed = stream.read(block_size)
                if overflowed:
                    logger.warning("Audio capture overflow")
                yield data[:, 0].copy()
            except KeyboardInterrupt:
                break
