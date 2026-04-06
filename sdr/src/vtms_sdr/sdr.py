"""RTL-SDR device management: open, configure, and stream IQ samples."""

from __future__ import annotations

import logging
import sys
import time
from typing import Generator

import numpy as np

from .errors import SDRStreamError
from .utils import format_frequency, validate_frequency

logger = logging.getLogger(__name__)


def _patch_librtlsdr_compat() -> None:
    """Patch pyrtlsdr to work with librtlsdr builds missing blog-fork symbols.

    The ``pyrtlsdr`` package eagerly binds ``rtlsdr_set_dithering`` (and several
    GPIO helpers) at import time via ``f = librtlsdr.<sym>`` at module scope in
    ``rtlsdr/librtlsdr.py``.  These symbols may be absent even in rtl-sdr-blog
    releases (e.g. v1.3.6 lacks them).

    We temporarily replace ``ctypes.CDLL`` with a subclass whose ``__getattr__``
    returns a no-op stub for the missing symbols, then re-import ``rtlsdr``.
    """
    import ctypes

    # Remove partially-loaded rtlsdr modules so the next import starts fresh.
    for mod_name in [k for k in sys.modules if k.startswith("rtlsdr")]:
        del sys.modules[mod_name]

    # Symbols that pyrtlsdr expects but may be absent from the C library.
    _optional_symbols = frozenset(
        [
            "rtlsdr_set_dithering",
            "rtlsdr_set_gpio_output",
            "rtlsdr_set_gpio_input",
            "rtlsdr_set_gpio_bit",
            "rtlsdr_get_gpio_bit",
            "rtlsdr_set_gpio_byte",
            "rtlsdr_get_gpio_byte",
            "rtlsdr_set_gpio_status",
        ]
    )

    _OrigCDLL = ctypes.CDLL

    class _StubCDLL(_OrigCDLL):
        """CDLL subclass that returns no-op stubs for missing optional symbols."""

        def __getattr__(self, name: str):
            try:
                return super().__getattr__(name)
            except AttributeError:
                if name in _optional_symbols:
                    stub = ctypes.CFUNCTYPE(ctypes.c_int)(lambda *_a: 0)
                    setattr(self, name, stub)
                    return stub
                raise

    # Temporarily install the subclass so pyrtlsdr's re-import uses it.
    ctypes.CDLL = _StubCDLL  # type: ignore[misc]
    logger.debug(
        "Installed CDLL shim for librtlsdr compatibility "
        "(missing symbols will be stubbed)"
    )


__all__ = [
    "DEFAULT_BLOCK_SIZE",
    "DEFAULT_SAMPLE_RATE",
    "SDRDevice",
    "SDRStreamError",
]

# Default sample rate suitable for wideband FM and general use
DEFAULT_SAMPLE_RATE = 2_400_000  # 2.4 Msps
# Block size aligned to one librtlsdr async USB buffer (262144 bytes =
# 131072 complex samples).  The previous 262144-sample block spanned two
# async buffers; the junction between them dropped IQ samples, producing
# a phase spike that the FM discriminator converted into a periodic
# audible "flap" at the block rate.  Halving the block keeps each read
# within a single USB transfer, pushing any gap to the block boundary
# where the existing glitch repair (demod stage 9) catches it.
DEFAULT_BLOCK_SIZE = 131_072  # ~54.6ms of samples at 2.4 Msps


class SDRDevice:
    """Context manager wrapping an RTL-SDR dongle via pyrtlsdr.

    Usage:
        with SDRDevice() as sdr:
            sdr.configure(center_freq=146_520_000, gain='auto')
            for iq_block in sdr.stream():
                process(iq_block)
    """

    def __init__(self, device_index: int = 0):
        self._device_index = device_index
        self._sdr = None

    def __enter__(self) -> SDRDevice:
        self.open()
        return self

    def __exit__(self, exc_type, exc_val, exc_tb) -> None:
        self.close()

    def open(self) -> None:
        """Open the RTL-SDR device.

        Raises:
            RuntimeError: If no device is found or device can't be opened.
        """
        try:
            from rtlsdr import RtlSdr
        except ImportError:
            raise RuntimeError(
                "pyrtlsdr is not installed. Install with: pip install pyrtlsdr\n"
                "Also ensure librtlsdr is installed on your system."
            )
        except AttributeError as exc:
            if "rtlsdr_set_dithering" not in str(exc):
                raise
            logger.info(
                "librtlsdr missing optional symbols (dithering/GPIO). "
                "Applying compatibility shim."
            )
            import ctypes

            _orig_cdll = ctypes.CDLL
            _patch_librtlsdr_compat()
            try:
                from rtlsdr import RtlSdr
            finally:
                ctypes.CDLL = _orig_cdll

        try:
            self._sdr = RtlSdr(self._device_index)
        except Exception as e:
            error_msg = str(e).lower()
            if "no" in error_msg and ("device" in error_msg or "found" in error_msg):
                raise RuntimeError("No RTL-SDR device found. Is it plugged in?") from e
            elif "busy" in error_msg or "claimed" in error_msg:
                raise RuntimeError(
                    "RTL-SDR device is busy. "
                    "Check for other SDR applications (gqrx, rtl_fm, etc)."
                ) from e
            else:
                raise RuntimeError(f"Failed to open RTL-SDR device: {e}") from e

    def close(self) -> None:
        """Close the RTL-SDR device."""
        if self._sdr is not None:
            try:
                self._sdr.close()
            except Exception:
                pass
            self._sdr = None

    def configure(
        self,
        center_freq: int,
        sample_rate: int = DEFAULT_SAMPLE_RATE,
        gain: str | float = "auto",
        ppm: int = 0,
    ) -> None:
        """Configure the SDR device parameters.

        Args:
            center_freq: Center frequency in Hz.
            sample_rate: Sample rate in samples/second.
            gain: Gain in dB, or 'auto' for automatic gain.
            ppm: Crystal oscillator frequency correction in parts-per-million.
                 Use ``rtl_test -p`` to measure your dongle's PPM error.

        Raises:
            RuntimeError: If device is not open.
            ValueError: If frequency is out of range.
        """
        if self._sdr is None:
            raise RuntimeError("SDR device is not open")

        validate_frequency(center_freq)

        # Set frequency BEFORE sample rate to improve R820T PLL lock
        # reliability.  The tuner PLL is sensitive to the order of
        # configuration; setting sample_rate first can cause "PLL not
        # locked" errors, especially at high sample rates (≥2.4 Msps).
        if ppm:
            self._sdr.freq_correction = int(ppm)

        self._sdr.center_freq = center_freq
        self._sdr.sample_rate = sample_rate

        if gain == "auto":
            self._sdr.gain = "auto"
        else:
            self._sdr.gain = float(gain)

        # Allow PLL to settle — R820T needs time to lock onto the new
        # frequency; without this the first reads contain stale IQ data.
        time.sleep(0.05)

    def set_gain(self, gain: str | float) -> None:
        """Set the SDR gain at runtime.

        Args:
            gain: Gain in dB, or 'auto' for automatic gain.

        Raises:
            RuntimeError: If device is not open.
        """
        if self._sdr is None:
            raise RuntimeError("SDR device is not open")

        if gain == "auto":
            self._sdr.gain = "auto"
        else:
            self._sdr.gain = float(gain)

    def set_ppm(self, ppm: int) -> None:
        """Set the PPM frequency correction at runtime.

        Args:
            ppm: Crystal oscillator frequency correction in parts-per-million.

        Raises:
            RuntimeError: If device is not open.
        """
        if self._sdr is None:
            raise RuntimeError("SDR device is not open")

        self._sdr.freq_correction = int(ppm)

    def set_center_freq(self, freq_hz: int) -> None:
        """Set the center frequency at runtime.

        Args:
            freq_hz: Center frequency in Hz.

        Raises:
            RuntimeError: If device is not open.
            ValueError: If frequency is out of range.
        """
        if self._sdr is None:
            raise RuntimeError("SDR device is not open")

        validate_frequency(freq_hz)
        self._sdr.center_freq = freq_hz

    def stream(
        self,
        block_size: int = DEFAULT_BLOCK_SIZE,
    ) -> Generator[np.ndarray, None, None]:
        """Yield blocks of complex IQ samples from the SDR.

        Each block is a numpy array of complex64 values with shape (block_size,).
        Real part = I (in-phase), Imaginary part = Q (quadrature).

        Args:
            block_size: Number of IQ samples per block.

        Yields:
            numpy.ndarray of complex64 IQ samples.

        Raises:
            RuntimeError: If device is not open.
            SDRStreamError: If an unrecoverable USB read error occurs.
        """
        if self._sdr is None:
            raise RuntimeError("SDR device is not open")

        max_retries = 3
        while True:
            try:
                samples = self._sdr.read_samples(block_size)
                yield np.array(samples, dtype=np.complex64)
            except KeyboardInterrupt:
                break
            except IOError as e:
                logger.warning("USB read error: %s. Attempting recovery...", e)
                recovered = False
                for attempt in range(1, max_retries + 1):
                    delay = 0.1 * (2 ** (attempt - 1))  # 0.1, 0.2, 0.4s
                    logger.info(
                        "Recovery attempt %d/%d after %.1fs delay",
                        attempt,
                        max_retries,
                        delay,
                    )
                    time.sleep(delay)
                    try:
                        samples = self._sdr.read_samples(block_size)
                        yield np.array(samples, dtype=np.complex64)
                        recovered = True
                        break
                    except IOError:
                        continue
                if not recovered:
                    logger.error(
                        "Recovery failed after %d attempts. Stopping.",
                        max_retries,
                    )
                    raise SDRStreamError("Recovery failed after USB read error") from e

    def read_samples(self, num_samples: int = DEFAULT_BLOCK_SIZE) -> np.ndarray:
        """Read a single block of IQ samples (non-streaming).

        Useful for scanner operations that need a single measurement.

        Args:
            num_samples: Number of samples to read.

        Returns:
            numpy.ndarray of complex64 IQ samples.
        """
        if self._sdr is None:
            raise RuntimeError("SDR device is not open")

        samples = self._sdr.read_samples(num_samples)
        return np.array(samples, dtype=np.complex64)

    @property
    def center_freq(self) -> int:
        """Current center frequency in Hz."""
        if self._sdr is None:
            return 0
        return int(self._sdr.center_freq)

    @property
    def sample_rate(self) -> int:
        """Current sample rate in samples/second."""
        if self._sdr is None:
            return 0
        return int(self._sdr.sample_rate)

    def get_info(self) -> dict:
        """Return device info as a dictionary."""
        if self._sdr is None:
            return {"status": "closed"}

        return {
            "center_freq": self.center_freq,
            "center_freq_str": format_frequency(self.center_freq),
            "sample_rate": self.sample_rate,
            "gain": self._sdr.gain,
        }
