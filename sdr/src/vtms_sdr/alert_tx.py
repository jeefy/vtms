"""Alert-triggered TTS radio transmission via APRS-K1 PRO."""

from __future__ import annotations

import logging
import os
import tempfile
import threading
import time

import numpy as np

try:
    import sounddevice as sd
except OSError:
    sd = None  # type: ignore[assignment]

try:
    import soundfile as sf
except OSError:
    sf = None  # type: ignore[assignment]

try:
    import pyttsx3
except ImportError:
    pyttsx3 = None  # type: ignore[assignment]

logger = logging.getLogger(__name__)

__all__ = ["AlertTransmitter"]


class AlertTransmitter:
    """Converts alert text to speech and transmits via K1 PRO auto-PTT.

    The K1 PRO cable detects outgoing audio and automatically keys the
    radio (VOX-triggered PTT). No GPIO or serial control needed.
    """

    def __init__(
        self,
        device: str | int | None = None,
        cooldown_s: float = 60.0,
        max_duration_s: float = 10.0,
        sample_rate: int = 48000,
    ) -> None:
        self._device = device
        self._cooldown_s = cooldown_s
        self._max_duration_s = max_duration_s
        self._sample_rate = sample_rate
        self._enabled = False
        self._lock = threading.Lock()
        self._tx_lock = threading.Lock()
        self._cooldowns: dict[str, float] = {}
        self._mute_fn = None
        self._unmute_fn = None
        self._engine = None

    @property
    def enabled(self) -> bool:
        return self._enabled

    @enabled.setter
    def enabled(self, value: bool) -> None:
        self._enabled = value
        logger.info("TX %s", "enabled" if value else "disabled")

    def set_mute_callbacks(self, mute_fn, unmute_fn) -> None:
        """Register callbacks to mute/unmute RX capture during TX."""
        self._mute_fn = mute_fn
        self._unmute_fn = unmute_fn

    def speak(self, text: str, alert_type: str = "default") -> bool:
        """Convert text to speech and play to K1 PRO for transmission.

        Returns True if transmitted, False if disabled/cooldown/busy/error.
        """
        if not self._enabled:
            logger.debug("TX disabled, dropping: %s", text)
            return False

        with self._lock:
            now = time.monotonic()
            last_tx = self._cooldowns.get(alert_type, 0.0)
            if (now - last_tx) < self._cooldown_s:
                logger.debug("TX cooldown for '%s', dropping: %s", alert_type, text)
                return False

        if not self._tx_lock.acquire(blocking=False):
            logger.debug("TX busy, dropping: %s", text)
            return False

        try:
            self._transmit(text, alert_type)
            return True
        except Exception:
            logger.warning("TX failed for '%s'", text, exc_info=True)
            return False
        finally:
            self._tx_lock.release()

    def _transmit(self, text: str, alert_type: str) -> None:
        """Generate TTS audio and play to device."""
        if pyttsx3 is None:
            raise RuntimeError(
                "pyttsx3 not installed. Install with: uv sync --group tx"
            )

        logger.info("TX: %s", text)

        if self._mute_fn:
            self._mute_fn()

        try:
            if self._engine is None:
                self._engine = pyttsx3.init()
                self._engine.setProperty("rate", 150)

            tmp_fd, tmp_path = tempfile.mkstemp(suffix=".wav")
            os.close(tmp_fd)

            try:
                self._engine.save_to_file(text, tmp_path)
                self._engine.runAndWait()
                audio, sr = sf.read(tmp_path, dtype="float32")
            finally:
                os.unlink(tmp_path)

            # Flatten to mono if stereo
            if audio.ndim > 1:
                audio = audio[:, 0]

            # Truncate to max duration
            max_samples = int(self._max_duration_s * sr)
            if len(audio) > max_samples:
                audio = audio[:max_samples]
                logger.warning("TX truncated to %.1fs", self._max_duration_s)

            # Resample if needed
            if sr != self._sample_rate:
                from scipy.signal import resample

                num = int(len(audio) * self._sample_rate / sr)
                audio = resample(audio, num).astype(np.float32)

            # Pad with silence for PTT activation/release
            pad = np.zeros(int(self._sample_rate * 0.3), dtype=np.float32)
            audio = np.concatenate([pad, audio.astype(np.float32), pad])

            sd.play(
                audio,
                samplerate=self._sample_rate,
                device=self._device,
                blocking=True,
            )

            with self._lock:
                self._cooldowns[alert_type] = time.monotonic()

            logger.info("TX complete (%.1fs)", len(audio) / self._sample_rate)

        finally:
            if self._unmute_fn:
                self._unmute_fn()
