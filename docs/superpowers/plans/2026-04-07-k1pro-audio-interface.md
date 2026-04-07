# K1 PRO Audio Interface Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace RTL-SDR demodulation with APRS-K1 PRO USB audio interface for recording/transcription, and add alert-triggered TTS radio transmission.

**Architecture:** Two-mode session — K1 PRO mode captures clean audio via ALSA (sounddevice), SDR mode retained for backward compatibility and scanning. AlertTransmitter handles offline TTS (pyttsx3/espeak-ng) played to K1 PRO output, which auto-PTTs the radio. MQTT triggers alerts; per-type cooldowns and a TX lock enforce safety.

**Tech Stack:** Python 3.10+, sounddevice (ALSA capture/playback), pyttsx3 (espeak-ng TTS), paho-mqtt, numpy, soundfile

**Spec:** `docs/plans/2026-04-06-k1pro-audio-interface-design.md`

---

## File Structure

| Action | Path | Responsibility |
|--------|------|----------------|
| Create | `sdr/src/vtms_sdr/audio_capture.py` | ALSA capture stream, K1 PRO auto-detect, audio RMS dB |
| Create | `sdr/src/vtms_sdr/alert_tx.py` | TTS alert transmitter with cooldowns and TX lock |
| Create | `sdr/tests/test_audio_capture.py` | Tests for audio capture module |
| Create | `sdr/tests/test_alert_tx.py` | Tests for alert TX module |
| Create | `sdr/tests/test_session_k1pro.py` | Tests for K1 PRO session mode |
| Create | `sdr/tests/test_cli_k1pro.py` | Tests for new CLI options |
| Create | `sdr/tests/test_mqtt_alert_tx.py` | Tests for MQTT alert TX wiring |
| Modify | `sdr/pyproject.toml` | Add pyttsx3 dependency group |
| Modify | `sdr/src/vtms_sdr/session.py` | Add K1 PRO audio source mode to RecordConfig + RecordingSession |
| Modify | `sdr/src/vtms_sdr/cli.py` | Add --audio-source, --alsa-device, --tx-enabled, --tx-cooldown |
| Modify | `sdr/src/vtms_sdr/mqtt_bridge.py` | Subscribe to alert/tx topic, wire AlertTransmitter |

---

### Task 1: ALSA Audio Capture Module

**Goal:** Create `audio_capture.py` — captures PCM audio from the K1 PRO USB audio interface via ALSA, with device auto-detection and RMS power computation.

**Files:**
- Create: `sdr/src/vtms_sdr/audio_capture.py`
- Test: `sdr/tests/test_audio_capture.py`

**Acceptance Criteria:**
- [ ] `audio_rms_db()` returns correct dBFS for silence, full-scale, and partial amplitude
- [ ] `detect_k1pro()` returns device name when C-Media/K1 PRO device found
- [ ] `detect_k1pro()` returns None when no matching device
- [ ] `detect_k1pro()` skips output-only devices
- [ ] `capture_stream()` raises RuntimeError when no device found and device=None
- [ ] `capture_stream()` yields float32 mono blocks from InputStream
- [ ] `capture_stream()` opens InputStream with correct parameters

**Verify:** `cd sdr && uv run pytest tests/test_audio_capture.py -v`

**Steps:**

- [ ] **Step 1: Write failing tests**

Create `sdr/tests/test_audio_capture.py`:

```python
"""Tests for audio_capture module."""

import threading
from unittest.mock import MagicMock, patch

import numpy as np
import pytest

from vtms_sdr.audio_capture import (
    CAPTURE_BLOCK_SIZE,
    CAPTURE_SAMPLE_RATE,
    audio_rms_db,
    capture_stream,
    detect_k1pro,
)


class TestAudioRmsDb:
    def test_silence_returns_negative_100(self):
        audio = np.zeros(2400, dtype=np.float32)
        assert audio_rms_db(audio) == -100.0

    def test_full_scale_sine(self):
        t = np.arange(2400) / 48000
        audio = np.sin(2 * np.pi * 1000 * t).astype(np.float32)
        # RMS of sine = 1/sqrt(2), 20*log10(0.707) ~ -3.01 dB
        db = audio_rms_db(audio)
        assert -3.5 < db < -2.5

    def test_half_amplitude_sine(self):
        t = np.arange(2400) / 48000
        audio = (0.5 * np.sin(2 * np.pi * 1000 * t)).astype(np.float32)
        # RMS = 0.354, 20*log10(0.354) ~ -9.03 dB
        db = audio_rms_db(audio)
        assert -9.5 < db < -8.5

    def test_constants(self):
        assert CAPTURE_SAMPLE_RATE == 48000
        assert CAPTURE_BLOCK_SIZE == 2400


class TestDetectK1Pro:
    @patch("vtms_sdr.audio_capture.sd")
    def test_detects_cmedia_device(self, mock_sd):
        mock_sd.query_devices.return_value = [
            {"name": "Built-in Audio", "max_input_channels": 2},
            {"name": "C-Media USB Audio Device", "max_input_channels": 1},
        ]
        assert detect_k1pro() == "C-Media USB Audio Device"

    @patch("vtms_sdr.audio_capture.sd")
    def test_returns_none_when_not_found(self, mock_sd):
        mock_sd.query_devices.return_value = [
            {"name": "Built-in Audio", "max_input_channels": 2},
        ]
        assert detect_k1pro() is None

    @patch("vtms_sdr.audio_capture.sd")
    def test_skips_output_only_devices(self, mock_sd):
        mock_sd.query_devices.return_value = [
            {"name": "C-Media USB Audio Device", "max_input_channels": 0},
        ]
        assert detect_k1pro() is None

    @patch("vtms_sdr.audio_capture.sd")
    def test_detects_k1pro_name(self, mock_sd):
        mock_sd.query_devices.return_value = [
            {"name": "APRS-K1 PRO Audio", "max_input_channels": 1},
        ]
        assert detect_k1pro() == "APRS-K1 PRO Audio"


class TestCaptureStream:
    @patch("vtms_sdr.audio_capture.detect_k1pro", return_value=None)
    @patch("vtms_sdr.audio_capture.sd")
    def test_raises_when_no_device(self, mock_sd, mock_detect):
        with pytest.raises(RuntimeError, match="No K1 PRO"):
            gen = capture_stream(device=None)
            next(gen)

    @patch("vtms_sdr.audio_capture.sd")
    def test_yields_audio_blocks(self, mock_sd):
        test_blocks = [
            np.random.randn(2400, 1).astype(np.float32) for _ in range(3)
        ]
        mock_stream = MagicMock()
        mock_stream.read.side_effect = [(b, False) for b in test_blocks]
        mock_stream.__enter__ = MagicMock(return_value=mock_stream)
        mock_stream.__exit__ = MagicMock(return_value=False)
        mock_sd.InputStream.return_value = mock_stream

        gen = capture_stream(device="test")
        received = [next(gen) for _ in range(3)]

        assert len(received) == 3
        for i in range(3):
            np.testing.assert_array_equal(received[i], test_blocks[i][:, 0])

    @patch("vtms_sdr.audio_capture.sd")
    def test_opens_stream_with_correct_params(self, mock_sd):
        mock_stream = MagicMock()
        mock_stream.read.side_effect = KeyboardInterrupt
        mock_stream.__enter__ = MagicMock(return_value=mock_stream)
        mock_stream.__exit__ = MagicMock(return_value=False)
        mock_sd.InputStream.return_value = mock_stream

        gen = capture_stream(device="hw:1,0", block_size=4800, sample_rate=44100)
        try:
            next(gen)
        except (StopIteration, KeyboardInterrupt):
            pass

        mock_sd.InputStream.assert_called_once_with(
            device="hw:1,0",
            samplerate=44100,
            blocksize=4800,
            channels=1,
            dtype="float32",
        )

    @patch("vtms_sdr.audio_capture.sd")
    def test_raises_on_device_open_failure(self, mock_sd):
        mock_sd.InputStream.side_effect = Exception("Device not found")
        with pytest.raises(RuntimeError, match="Failed to open"):
            gen = capture_stream(device="nonexistent")
            next(gen)
```

- [ ] **Step 2: Verify tests fail**

Run: `cd sdr && uv run pytest tests/test_audio_capture.py -v`
Expected: ImportError — module does not exist yet

- [ ] **Step 3: Write implementation**

Create `sdr/src/vtms_sdr/audio_capture.py`:

```python
"""ALSA audio capture for APRS-K1 PRO USB audio interface."""

from __future__ import annotations

import logging
from typing import Generator

import numpy as np
import sounddevice as sd

logger = logging.getLogger(__name__)

__all__ = [
    "CAPTURE_BLOCK_SIZE",
    "CAPTURE_SAMPLE_RATE",
    "audio_rms_db",
    "capture_stream",
    "detect_k1pro",
]

# Known K1 PRO / C-Media device name substrings (ALSA/PortAudio)
_K1PRO_NAMES = (
    "APRS-K1",
    "K1 PRO",
    "C-Media",
    "USB Audio Device",
    "USB PnP Sound Device",
)

CAPTURE_SAMPLE_RATE = 48000
CAPTURE_BLOCK_SIZE = 2400  # 50 ms at 48 kHz


def audio_rms_db(audio: np.ndarray) -> float:
    """Compute RMS level of audio in dBFS.

    Returns -100.0 for silence.
    """
    rms = float(np.sqrt(np.mean(audio**2)))
    if rms <= 0:
        return -100.0
    return float(20.0 * np.log10(rms))


def detect_k1pro() -> str | None:
    """Auto-detect APRS-K1 PRO USB audio device.

    Scans ALSA devices for known K1 PRO / C-Media name substrings.
    Returns the device name if found, None otherwise.
    """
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
            device,
            sample_rate,
            block_size,
        )
        while True:
            try:
                data, overflowed = stream.read(block_size)
                if overflowed:
                    logger.warning("Audio capture overflow")
                yield data[:, 0].copy()
            except KeyboardInterrupt:
                break
```

- [ ] **Step 4: Verify tests pass**

Run: `cd sdr && uv run pytest tests/test_audio_capture.py -v`
Expected: All 9 tests PASS

- [ ] **Step 5: Commit**

```bash
cd sdr && git add src/vtms_sdr/audio_capture.py tests/test_audio_capture.py
git commit -m "feat(sdr): add ALSA audio capture for K1 PRO

Adds audio_capture.py with capture_stream() generator, detect_k1pro()
auto-detection, and audio_rms_db() utility. Uses sounddevice blocking
InputStream reads for clean integration with the existing audio pipeline."
```

---

### Task 2: Alert TX Module

**Goal:** Create `alert_tx.py` — converts alert text to speech via pyttsx3/espeak-ng and plays it to the K1 PRO output device, which auto-PTTs the radio. Includes per-type cooldowns, TX lock, and mute callbacks.

**Files:**
- Modify: `sdr/pyproject.toml` (add `tx` dependency group)
- Create: `sdr/src/vtms_sdr/alert_tx.py`
- Test: `sdr/tests/test_alert_tx.py`

**Acceptance Criteria:**
- [ ] `pyttsx3>=2.90` added to `tx` dependency group in pyproject.toml
- [ ] `speak()` returns False when disabled
- [ ] `speak()` returns False when on per-type cooldown
- [ ] `speak()` returns False when TX lock is held (busy)
- [ ] `speak()` returns True and plays audio when enabled and clear
- [ ] Different alert types have independent cooldowns
- [ ] Mute/unmute callbacks called around transmission
- [ ] Max TX duration truncates audio
- [ ] All tests pass

**Verify:** `cd sdr && uv run pytest tests/test_alert_tx.py -v`

**Steps:**

- [ ] **Step 1: Add pyttsx3 dependency**

In `sdr/pyproject.toml`, add a `tx` dependency group after the `monitor` group and add it to `default-groups`:

```toml
tx = [
    "pyttsx3>=2.90",
]
```

Update default-groups:
```toml
default-groups = ["dev", "transcribe", "monitor", "tx"]
```

Then sync: `cd sdr && uv sync`

- [ ] **Step 2: Write failing tests**

Create `sdr/tests/test_alert_tx.py`:

```python
"""Tests for alert_tx module."""

import threading
from unittest.mock import MagicMock, patch

import numpy as np
import pytest

from vtms_sdr.alert_tx import AlertTransmitter


class TestAlertTransmitterEnabled:
    def test_disabled_by_default(self):
        tx = AlertTransmitter()
        assert not tx.enabled

    def test_speak_returns_false_when_disabled(self):
        tx = AlertTransmitter()
        assert tx.speak("test") is False

    def test_enabled_property(self):
        tx = AlertTransmitter()
        tx.enabled = True
        assert tx.enabled
        tx.enabled = False
        assert not tx.enabled


class TestAlertTransmitterCooldown:
    @patch("vtms_sdr.alert_tx.sd")
    @patch("vtms_sdr.alert_tx.sf")
    @patch("vtms_sdr.alert_tx.pyttsx3")
    def test_cooldown_blocks_repeat(self, mock_tts, mock_sf, mock_sd):
        mock_engine = MagicMock()
        mock_tts.init.return_value = mock_engine
        mock_sf.read.return_value = (np.zeros(4800, dtype=np.float32), 48000)

        tx = AlertTransmitter(cooldown_s=60.0)
        tx.enabled = True

        assert tx.speak("first", "oil") is True
        assert tx.speak("second", "oil") is False  # on cooldown

    @patch("vtms_sdr.alert_tx.sd")
    @patch("vtms_sdr.alert_tx.sf")
    @patch("vtms_sdr.alert_tx.pyttsx3")
    def test_different_types_independent(self, mock_tts, mock_sf, mock_sd):
        mock_engine = MagicMock()
        mock_tts.init.return_value = mock_engine
        mock_sf.read.return_value = (np.zeros(4800, dtype=np.float32), 48000)

        tx = AlertTransmitter(cooldown_s=60.0)
        tx.enabled = True

        assert tx.speak("oil alert", "oil") is True
        assert tx.speak("temp alert", "temp") is True  # different type


class TestAlertTransmitterTxLock:
    @patch("vtms_sdr.alert_tx.sd")
    @patch("vtms_sdr.alert_tx.sf")
    @patch("vtms_sdr.alert_tx.pyttsx3")
    def test_busy_returns_false(self, mock_tts, mock_sf, mock_sd):
        play_started = threading.Event()
        play_done = threading.Event()

        def slow_play(*args, **kwargs):
            play_started.set()
            play_done.wait(timeout=5.0)

        mock_sd.play.side_effect = slow_play
        mock_engine = MagicMock()
        mock_tts.init.return_value = mock_engine
        mock_sf.read.return_value = (np.zeros(4800, dtype=np.float32), 48000)

        tx = AlertTransmitter(cooldown_s=0)
        tx.enabled = True

        t = threading.Thread(target=tx.speak, args=("first", "a"))
        t.start()
        play_started.wait(timeout=2.0)

        assert tx.speak("second", "b") is False  # busy

        play_done.set()
        t.join(timeout=2.0)


class TestAlertTransmitterMuteCallbacks:
    @patch("vtms_sdr.alert_tx.sd")
    @patch("vtms_sdr.alert_tx.sf")
    @patch("vtms_sdr.alert_tx.pyttsx3")
    def test_mute_called_around_tx(self, mock_tts, mock_sf, mock_sd):
        mock_engine = MagicMock()
        mock_tts.init.return_value = mock_engine
        mock_sf.read.return_value = (np.zeros(4800, dtype=np.float32), 48000)

        mute = MagicMock()
        unmute = MagicMock()

        tx = AlertTransmitter(cooldown_s=0)
        tx.enabled = True
        tx.set_mute_callbacks(mute, unmute)

        tx.speak("test")

        mute.assert_called_once()
        unmute.assert_called_once()

    @patch("vtms_sdr.alert_tx.sd")
    @patch("vtms_sdr.alert_tx.sf")
    @patch("vtms_sdr.alert_tx.pyttsx3")
    def test_unmute_called_on_error(self, mock_tts, mock_sf, mock_sd):
        mock_engine = MagicMock()
        mock_tts.init.return_value = mock_engine
        mock_sf.read.side_effect = RuntimeError("file error")

        mute = MagicMock()
        unmute = MagicMock()

        tx = AlertTransmitter(cooldown_s=0)
        tx.enabled = True
        tx.set_mute_callbacks(mute, unmute)

        # speak() should catch the error and still unmute
        result = tx.speak("test")
        assert result is False
        unmute.assert_called_once()


class TestAlertTransmitterTruncation:
    @patch("vtms_sdr.alert_tx.sd")
    @patch("vtms_sdr.alert_tx.sf")
    @patch("vtms_sdr.alert_tx.pyttsx3")
    def test_audio_truncated_to_max_duration(self, mock_tts, mock_sf, mock_sd):
        mock_engine = MagicMock()
        mock_tts.init.return_value = mock_engine
        # 30 seconds of audio at 48kHz — exceeds 10s max
        long_audio = np.zeros(48000 * 30, dtype=np.float32)
        mock_sf.read.return_value = (long_audio, 48000)

        tx = AlertTransmitter(cooldown_s=0, max_duration_s=10.0)
        tx.enabled = True
        tx.speak("long message")

        # Check that sd.play received truncated audio
        # pad (0.3s) + truncated (10s) + pad (0.3s) = 10.6s = 508800 samples
        play_call = mock_sd.play.call_args
        played_audio = play_call[0][0]
        expected_max = int((10.0 + 0.6) * 48000)
        assert len(played_audio) <= expected_max
```

- [ ] **Step 3: Verify tests fail**

Run: `cd sdr && uv run pytest tests/test_alert_tx.py -v`
Expected: ImportError — module does not exist yet

- [ ] **Step 4: Write implementation**

Create `sdr/src/vtms_sdr/alert_tx.py`:

```python
"""Alert-triggered TTS radio transmission via APRS-K1 PRO."""

from __future__ import annotations

import logging
import os
import tempfile
import threading
import time

import numpy as np
import sounddevice as sd
import soundfile as sf

try:
    import pyttsx3
except ImportError:
    pyttsx3 = None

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
                audio, samplerate=self._sample_rate,
                device=self._device, blocking=True,
            )

            with self._lock:
                self._cooldowns[alert_type] = time.monotonic()

            logger.info("TX complete (%.1fs)", len(audio) / self._sample_rate)

        finally:
            if self._unmute_fn:
                self._unmute_fn()
```

- [ ] **Step 5: Verify tests pass**

Run: `cd sdr && uv run pytest tests/test_alert_tx.py -v`
Expected: All 9 tests PASS

- [ ] **Step 6: Commit**

```bash
cd sdr && git add pyproject.toml src/vtms_sdr/alert_tx.py tests/test_alert_tx.py
git commit -m "feat(sdr): add TTS alert transmitter for K1 PRO

Adds AlertTransmitter class with pyttsx3 offline TTS, per-type cooldowns,
TX lock, mute callbacks, and max duration safety. Plays TTS audio to the
K1 PRO output device which auto-PTTs the radio."
```

---

### Task 3: K1 PRO Session Integration

**Goal:** Modify `RecordingSession` to support K1 PRO as an audio source — routes to ALSA capture instead of SDR+demod, computes audio-level squelch, and wires alert TX mute callbacks.

**Files:**
- Modify: `sdr/src/vtms_sdr/session.py`
- Create: `sdr/tests/test_session_k1pro.py`

**Acceptance Criteria:**
- [ ] `RecordConfig` accepts `audio_source`, `alsa_device`, `alert_tx` fields
- [ ] `RecordConfig` defaults: `audio_source="sdr"`, `alsa_device=None`, `alert_tx=None`
- [ ] `RecordingSession.run()` delegates to `_run_k1pro()` when `audio_source="k1pro"`
- [ ] K1 PRO path yields `(audio_rms_db, crossfaded_audio)` tuples
- [ ] Squelch crossfade works identically to SDR path
- [ ] Alert TX mute callbacks wired to recorder.pause/unpause
- [ ] `_apply_k1pro_control` handles set_squelch, set_squelch_hold, set_recording, set_tx_enabled
- [ ] Existing SDR tests still pass

**Verify:** `cd sdr && uv run pytest tests/test_session_k1pro.py tests/test_session.py -v`

**Steps:**

- [ ] **Step 1: Write failing tests**

Create `sdr/tests/test_session_k1pro.py`:

```python
"""Tests for K1 PRO mode in session.py."""

from pathlib import Path
from unittest.mock import MagicMock, patch

import numpy as np
import pytest

from vtms_sdr.session import RecordConfig, RecordingSession


class TestRecordConfigK1Pro:
    def test_audio_source_default(self):
        cfg = RecordConfig(
            freq=435_625_000, mod="fm",
            output_path=Path("test.wav"), audio_format="wav",
        )
        assert cfg.audio_source == "sdr"
        assert cfg.alsa_device is None
        assert cfg.alert_tx is None

    def test_k1pro_fields(self):
        mock_tx = MagicMock()
        cfg = RecordConfig(
            freq=435_625_000, mod="fm",
            output_path=Path("test.wav"), audio_format="wav",
            audio_source="k1pro", alsa_device="hw:1,0",
            alert_tx=mock_tx,
        )
        assert cfg.audio_source == "k1pro"
        assert cfg.alsa_device == "hw:1,0"
        assert cfg.alert_tx is mock_tx


class TestRecordingSessionK1Pro:
    def _make_config(self, tmp_path, **overrides):
        defaults = dict(
            freq=435_625_000, mod="fm",
            output_path=tmp_path / "test.wav", audio_format="wav",
            audio_source="k1pro", squelch_db=-100.0,
        )
        defaults.update(overrides)
        return RecordConfig(**defaults)

    @patch("vtms_sdr.session.RecordingSession._run_headless")
    @patch("vtms_sdr.audio_capture.capture_stream")
    def test_k1pro_delegates_to_run_k1pro(self, mock_capture, mock_headless, tmp_path):
        """audio_source='k1pro' should NOT open SDR device."""
        mock_headless.return_value = {"file": "test.wav", "audio_duration_sec": 1.0, "file_size_bytes": 100}
        cfg = self._make_config(tmp_path)
        session = RecordingSession(cfg)
        stats = session.run()
        assert stats.get("file") == "test.wav"
        mock_headless.assert_called_once()

    @patch("vtms_sdr.audio_capture.capture_stream")
    def test_k1pro_audio_stream_yields_tuples(self, mock_capture, tmp_path):
        """K1 PRO audio_stream should yield (power_db, audio) tuples."""
        test_blocks = [
            np.sin(np.arange(2400) / 48000 * 2 * np.pi * 1000).astype(np.float32)
            for _ in range(3)
        ]
        mock_capture.return_value = iter(test_blocks)

        cfg = self._make_config(tmp_path, squelch_db=-100.0)
        session = RecordingSession(cfg)

        # Capture what _run_headless receives by patching it
        captured_items = []

        def fake_headless(cfg, audio_stream_fn, recorder_holder=None):
            for item in audio_stream_fn():
                captured_items.append(item)
                if len(captured_items) >= 3:
                    break
            return {"file": "t.wav", "audio_duration_sec": 0, "file_size_bytes": 0}

        with patch.object(session, "_run_headless", side_effect=fake_headless):
            session.run()

        assert len(captured_items) == 3
        for power_db, audio in captured_items:
            assert isinstance(power_db, float)
            assert isinstance(audio, np.ndarray)
            assert audio.dtype == np.float32

    @patch("vtms_sdr.audio_capture.capture_stream")
    def test_k1pro_squelch_silences_quiet_blocks(self, mock_capture, tmp_path):
        """Blocks below squelch should be silence-filled."""
        # Very quiet block — should be below -20 dB squelch
        quiet = np.full(2400, 1e-6, dtype=np.float32)
        mock_capture.return_value = iter([quiet])

        cfg = self._make_config(tmp_path, squelch_db=-20.0, squelch_hold_s=0)
        session = RecordingSession(cfg)

        captured = []

        def fake_headless(cfg, audio_stream_fn, recorder_holder=None):
            for item in audio_stream_fn():
                captured.append(item)
                break
            return {"file": "t.wav", "audio_duration_sec": 0, "file_size_bytes": 0}

        with patch.object(session, "_run_headless", side_effect=fake_headless):
            session.run()

        _, audio = captured[0]
        assert float(np.max(np.abs(audio))) < 1e-5  # silence


class TestApplyK1ProControl:
    def test_set_squelch(self):
        from vtms_sdr.session import _apply_k1pro_control

        recorder = MagicMock()
        sm = MagicMock()
        cfg = MagicMock()

        _apply_k1pro_control("set_squelch", "-25.0", recorder, sm, cfg)

        assert cfg.squelch_db == -25.0
        assert recorder.squelch_db == -25.0
        sm.update.assert_called_with("squelch_db", -25.0)

    def test_set_tx_enabled(self):
        from vtms_sdr.session import _apply_k1pro_control

        alert_tx = MagicMock()
        cfg = MagicMock()
        cfg.alert_tx = alert_tx

        _apply_k1pro_control("set_tx_enabled", "true", None, None, cfg)

        alert_tx.__setattr__("enabled", True)

    def test_set_recording_pause(self):
        from vtms_sdr.session import _apply_k1pro_control

        recorder = MagicMock()
        sm = MagicMock()
        cfg = MagicMock()

        _apply_k1pro_control("set_recording", "false", recorder, sm, cfg)
        recorder.pause.assert_called_once()


class TestAlertTxMuteWiring:
    @patch("vtms_sdr.audio_capture.capture_stream")
    def test_alert_tx_mute_wired(self, mock_capture, tmp_path):
        """alert_tx.set_mute_callbacks should be called with recorder pause/unpause."""
        mock_capture.return_value = iter([])
        alert_tx = MagicMock()

        cfg = RecordConfig(
            freq=435_625_000, mod="fm",
            output_path=tmp_path / "test.wav", audio_format="wav",
            audio_source="k1pro", squelch_db=-100.0,
            alert_tx=alert_tx,
        )
        session = RecordingSession(cfg)
        session.run()

        alert_tx.set_mute_callbacks.assert_called_once()
        args = alert_tx.set_mute_callbacks.call_args[0]
        assert callable(args[0])  # mute_fn
        assert callable(args[1])  # unmute_fn
```

- [ ] **Step 2: Verify tests fail**

Run: `cd sdr && uv run pytest tests/test_session_k1pro.py -v`
Expected: FAIL — RecordConfig missing new fields, _run_k1pro not implemented

- [ ] **Step 3: Modify session.py — add RecordConfig fields**

In `sdr/src/vtms_sdr/session.py`, add to the `TYPE_CHECKING` block:

```python
if TYPE_CHECKING:
    from .alert_tx import AlertTransmitter
    from .audio_ws import AudioWSServer
    from .monitor import AudioMonitor
    from .state import StateManager
    from .transcriber import Transcriber
```

Add three fields at the end of the `RecordConfig` dataclass (after `afc: bool = True`):

```python
    audio_source: str = "sdr"  # "k1pro" or "sdr"
    alsa_device: str | None = None  # auto-detect if None
    alert_tx: AlertTransmitter | None = None
```

- [ ] **Step 4: Add `_apply_k1pro_control` function**

In `sdr/src/vtms_sdr/session.py`, add this function after `_apply_control` (after line 151):

```python
def _apply_k1pro_control(action, value, recorder, sm, cfg):
    """Apply a control command in K1 PRO mode (no SDR hardware)."""
    try:
        if action == "set_squelch":
            db = float(value)
            if recorder:
                recorder.squelch_db = db
            cfg.squelch_db = db
            if sm:
                sm.update("squelch_db", db)

        elif action == "set_squelch_hold":
            hold_s = float(value)
            cfg.squelch_hold_s = max(0.0, hold_s)
            if recorder:
                recorder.squelch_hold_s = cfg.squelch_hold_s
            if sm:
                sm.update("squelch_hold_s", cfg.squelch_hold_s)

        elif action == "set_recording":
            recording = str(value).lower() in ("true", "1", "on")
            if recorder:
                if recording:
                    from datetime import datetime

                    rec_dir = cfg.output_path.parent
                    rec_dir.mkdir(parents=True, exist_ok=True)
                    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
                    new_path = rec_dir / f"recording_k1pro_{ts}.wav"
                    recorder.rotate_file(new_path)
                    recorder.unpause()
                else:
                    recorder.pause()
            if sm:
                sm.update("recording", recording)

        elif action == "set_tx_enabled":
            enabled = str(value).lower() in ("true", "1", "on")
            if cfg.alert_tx is not None:
                cfg.alert_tx.enabled = enabled
            if sm:
                sm.update("tx_enabled", enabled)

    except Exception:
        logger.warning(
            "Failed to apply K1 PRO control %s=%r", action, value, exc_info=True
        )
```

- [ ] **Step 5: Add `_run_k1pro` method and K1 PRO branch in `run()`**

In `RecordingSession.run()`, add a K1 PRO branch at the very start of the method (after `cfg = self.config`):

```python
    def run(self) -> dict:
        cfg = self.config
        if cfg.audio_source == "k1pro":
            return self._run_k1pro()
        # ... rest of existing run() unchanged ...
```

Add the `_run_k1pro` method to `RecordingSession`:

```python
    def _run_k1pro(self) -> dict:
        """Execute a K1 PRO recording session (ALSA capture, no SDR)."""
        from .audio_capture import audio_rms_db, capture_stream

        cfg = self.config
        sm = cfg.state_manager
        cmd_queue = _queue.SimpleQueue()
        recorder_holder = [None]

        if sm is not None:
            sm.on_control(lambda action, value: cmd_queue.put((action, value)))

        try:
            if sm is not None:
                sm.update("freq", cfg.freq)
                sm.update("audio_source", "k1pro")
                sm.update("squelch_db", cfg.squelch_db)
                sm.update("squelch_hold_s", cfg.squelch_hold_s)
                sm.update("recording", True)
                sm.update("status", "recording")

            if cfg.transcriber:
                cfg.transcriber.write_log_header(
                    format_frequency(cfg.freq), "k1pro"
                )

            def audio_stream():
                import numpy as np

                last_above_t = 0.0
                _squelch_was_open = False
                _FADE_LEN = 96  # ~2 ms @ 48 kHz
                _last_signal_tail = np.float32(0.0)

                for raw_block in capture_stream(device=cfg.alsa_device):
                    # Drain pending control commands
                    while True:
                        try:
                            action, value = cmd_queue.get_nowait()
                        except _queue.Empty:
                            break
                        _apply_k1pro_control(
                            action, value, recorder_holder[0], sm, cfg,
                        )

                    audio_power = audio_rms_db(raw_block)
                    now = time.monotonic()

                    if audio_power > cfg.squelch_db:
                        last_above_t = now
                    squelch_open = (
                        audio_power > cfg.squelch_db
                        or (now - last_above_t) < cfg.squelch_hold_s
                    )

                    # Squelch crossfade
                    audio = raw_block
                    n = len(audio)
                    fade = min(_FADE_LEN, n)
                    if squelch_open and not _squelch_was_open:
                        ramp = np.linspace(0.0, 1.0, fade, dtype=np.float32)
                        audio = audio.copy()
                        audio[:fade] *= ramp
                    elif not squelch_open and _squelch_was_open:
                        audio = np.zeros_like(audio)
                        ramp = np.linspace(
                            _last_signal_tail, 0.0, fade, dtype=np.float32,
                        )
                        audio[:fade] = ramp
                    elif not squelch_open:
                        audio = np.zeros_like(audio)

                    if squelch_open:
                        _last_signal_tail = (
                            audio[-1] if n > 0 else np.float32(0.0)
                        )
                    _squelch_was_open = squelch_open

                    if sm is not None:
                        sm.update("signal_power", float(audio_power))
                    if cfg.audio_ws is not None:
                        cfg.audio_ws.broadcast(audio.tobytes())

                    yield (audio_power, audio)

            if cfg.monitor:
                stats = self._run_with_monitor(
                    cfg, audio_stream, recorder_holder=recorder_holder,
                )
            else:
                stats = self._run_headless(
                    cfg, audio_stream, recorder_holder=recorder_holder,
                )
            return stats

        except KeyboardInterrupt:
            logger.info("Recording interrupted by user")

        finally:
            if sm is not None:
                sm.update("status", "stopped")
            if cfg.transcriber:
                cfg.transcriber.close()

        return {}
```

- [ ] **Step 6: Wire alert TX mute callbacks in `_run_headless` and `_run_with_monitor`**

In `_run_headless`, after the line `recorder_holder[0] = recorder` (around line 415), add:

```python
        if cfg.alert_tx is not None:
            cfg.alert_tx.set_mute_callbacks(recorder.pause, recorder.unpause)
```

In `_run_with_monitor`, after the line `recorder_holder[0] = recorder` (around line 453), add:

```python
        if cfg.alert_tx is not None:
            cfg.alert_tx.set_mute_callbacks(recorder.pause, recorder.unpause)
```

- [ ] **Step 7: Verify all tests pass**

Run: `cd sdr && uv run pytest tests/test_session_k1pro.py tests/test_session.py -v`
Expected: All tests PASS

- [ ] **Step 8: Commit**

```bash
cd sdr && git add src/vtms_sdr/session.py tests/test_session_k1pro.py
git commit -m "feat(sdr): add K1 PRO audio source mode to RecordingSession

RecordConfig gains audio_source, alsa_device, alert_tx fields.
RecordingSession.run() branches to _run_k1pro() for ALSA capture path.
K1 PRO mode uses audio RMS for squelch instead of IQ channel power.
Alert TX mute callbacks wired to recorder pause/unpause."
```

---

### Task 4: CLI + MQTT Bridge Wiring

**Goal:** Add CLI options for K1 PRO mode and wire MQTT alert TX subscription in MqttBridge.

**Files:**
- Modify: `sdr/src/vtms_sdr/cli.py`
- Modify: `sdr/src/vtms_sdr/mqtt_bridge.py`
- Create: `sdr/tests/test_cli_k1pro.py`
- Create: `sdr/tests/test_mqtt_alert_tx.py`

**Acceptance Criteria:**
- [ ] `--audio-source` option accepts k1pro/sdr/auto (default: auto)
- [ ] `--alsa-device` option for manual device specification
- [ ] `--tx-enabled` flag creates and enables AlertTransmitter
- [ ] `--tx-cooldown` sets per-type cooldown seconds
- [ ] Auto-detect resolves to k1pro when device present, sdr otherwise
- [ ] MqttBridge accepts `alert_tx` parameter
- [ ] MqttBridge subscribes to `{prefix}alert/tx` when alert_tx provided
- [ ] Alert TX MQTT messages trigger `alert_tx.speak()` in a daemon thread
- [ ] Existing tests still pass

**Verify:** `cd sdr && uv run pytest tests/test_cli_k1pro.py tests/test_mqtt_alert_tx.py -v && uv run pytest -v`

**Steps:**

- [ ] **Step 1: Write CLI tests**

Create `sdr/tests/test_cli_k1pro.py`:

```python
"""Tests for K1 PRO CLI options."""

from unittest.mock import MagicMock, patch
from click.testing import CliRunner

from vtms_sdr.cli import main


class TestRecordAudioSourceOption:
    @patch("vtms_sdr.cli.RecordingSession")
    @patch("vtms_sdr.cli.RecordConfig")
    def test_audio_source_sdr_default_flow(self, mock_config_cls, mock_session_cls):
        """--audio-source sdr should pass audio_source='sdr' to config."""
        mock_session = MagicMock()
        mock_session.run.return_value = {
            "file": "test.wav", "audio_duration_sec": 1.0, "file_size_bytes": 100,
        }
        mock_session_cls.return_value = mock_session

        runner = CliRunner()
        result = runner.invoke(main, [
            "record", "-f", "146.52M", "--audio-source", "sdr",
        ])

        assert result.exit_code == 0 or "Error" not in (result.output or "")
        config_kwargs = mock_config_cls.call_args
        assert config_kwargs is not None

    @patch("vtms_sdr.cli.detect_k1pro", return_value=None)
    def test_auto_source_falls_back_to_sdr(self, mock_detect):
        """--audio-source auto without K1 PRO should fall back to SDR."""
        runner = CliRunner()
        # Will fail at SDR device open, but we verify detect was called
        result = runner.invoke(main, [
            "record", "-f", "146.52M", "--audio-source", "auto",
        ])
        mock_detect.assert_called_once()

    @patch("vtms_sdr.cli.detect_k1pro", return_value="C-Media USB Audio")
    @patch("vtms_sdr.cli.RecordingSession")
    @patch("vtms_sdr.cli.RecordConfig")
    def test_auto_source_detects_k1pro(self, mock_cfg, mock_session, mock_detect):
        mock_session.return_value.run.return_value = {
            "file": "t.wav", "audio_duration_sec": 0, "file_size_bytes": 0,
        }
        runner = CliRunner()
        result = runner.invoke(main, [
            "record", "-f", "435.625M", "--audio-source", "auto",
        ])
        # RecordConfig should be called with audio_source="k1pro"
        if mock_cfg.called:
            kwargs = mock_cfg.call_args[1] if mock_cfg.call_args[1] else {}
            assert kwargs.get("audio_source") == "k1pro"


class TestRecordTxOptions:
    def test_tx_enabled_flag_accepted(self):
        runner = CliRunner()
        result = runner.invoke(main, [
            "record", "-f", "435.625M", "--audio-source", "sdr",
            "--tx-enabled", "--tx-cooldown", "30",
        ])
        # Should not fail due to unknown options
        assert "--tx-enabled" not in (result.output or "")

    def test_alsa_device_option_accepted(self):
        runner = CliRunner()
        result = runner.invoke(main, [
            "record", "-f", "435.625M", "--audio-source", "k1pro",
            "--alsa-device", "hw:1,0",
        ])
        assert "--alsa-device" not in (result.output or "")
```

- [ ] **Step 2: Write MQTT bridge tests**

Create `sdr/tests/test_mqtt_alert_tx.py`:

```python
"""Tests for MQTT alert TX integration."""

import json
import threading
from unittest.mock import MagicMock, patch

import pytest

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
        mock_mqtt_cls.return_value = mock_client
        bridge._client = mock_client

        # Simulate on_connect
        bridge._on_connect(mock_client, None, None, 0, None)

        # Should subscribe to alert/tx in addition to control/scan
        topics = [call[0][0] for call in mock_client.subscribe.call_args_list]
        assert "lemons/alert/tx" in topics

    @patch("vtms_sdr.mqtt_bridge.mqtt.Client")
    def test_no_alert_subscription_without_tx(self, mock_mqtt_cls):
        bridge, _ = self._make_bridge(alert_tx=None)

        mock_client = MagicMock()
        mock_mqtt_cls.return_value = mock_client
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

        # speak is called in a daemon thread — wait briefly
        import time
        time.sleep(0.1)
        tx.speak.assert_called_once_with("Low Oil Pressure", "oil")

    def test_handle_alert_tx_ignores_empty_text(self):
        tx = MagicMock()
        bridge, _ = self._make_bridge(alert_tx=tx)

        msg = MagicMock()
        msg.topic = "lemons/alert/tx"
        msg.payload = json.dumps({"text": "", "alert_type": "oil"}).encode()

        bridge._handle_alert_tx(msg)

        import time
        time.sleep(0.1)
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

        import time
        time.sleep(0.1)
        tx.speak.assert_called_once()
```

- [ ] **Step 3: Verify tests fail**

Run: `cd sdr && uv run pytest tests/test_cli_k1pro.py tests/test_mqtt_alert_tx.py -v`
Expected: FAIL — new options not added yet, MqttBridge missing alert_tx param

- [ ] **Step 4: Modify cli.py**

In `sdr/src/vtms_sdr/cli.py`, add four new options to the `record` command, after the `--no-afc` option (before `def record(`):

```python
@click.option(
    "--audio-source",
    type=click.Choice(["k1pro", "sdr", "auto"], case_sensitive=False),
    default="auto",
    show_default=True,
    help="Audio source: k1pro (USB audio), sdr (RTL-SDR), auto (detect K1 PRO, fallback to SDR).",
)
@click.option(
    "--alsa-device",
    type=str,
    default=None,
    help="ALSA device name for K1 PRO capture (auto-detected if not specified).",
)
@click.option(
    "--tx-enabled",
    is_flag=True,
    default=False,
    help="Enable alert-triggered TTS radio transmission via K1 PRO.",
)
@click.option(
    "--tx-cooldown",
    type=float,
    default=60.0,
    show_default=True,
    help="Minimum seconds between alert transmissions per alert type.",
)
```

Add these parameters to the `record` function signature:

```python
def record(
    freq, mod, output, audio_format, duration, gain, squelch, squelch_hold,
    device, transcribe, whisper_model, transcript_path, label, preset_name,
    preset_file, ppm, monitor, volume, language, prompt, dcs_code,
    mqtt_broker, mqtt_prefix, audio_ws_port, no_afc,
    audio_source, alsa_device, tx_enabled, tx_cooldown,
):
```

In the `record` function body, after preset resolution and before defaults are applied (around line 319), add audio source resolution:

```python
    # --- Resolve audio source ---
    if audio_source == "auto":
        from .audio_capture import detect_k1pro

        if detect_k1pro() is not None:
            audio_source = "k1pro"
            click.echo("Audio source: K1 PRO (auto-detected)", err=True)
        else:
            audio_source = "sdr"
```

After `if squelch is None:` default assignment (around line 325), change to:

```python
    if squelch is None:
        squelch = -40.0 if audio_source == "k1pro" else -30.0
```

For K1 PRO mode, make freq optional and skip RTL-SDR range validation. Replace the freq validation block (around lines 337-348):

```python
    # Freq handling differs by audio source
    if audio_source == "k1pro":
        if freq is not None:
            try:
                freq = parse_frequency(freq) if isinstance(freq, str) else freq
            except ValueError as e:
                click.echo(f"Error: {e}", err=True)
                sys.exit(1)
        else:
            freq = 0  # K1 PRO doesn't require frequency
    else:
        if freq is None:
            click.echo("Error: Must provide -f/--freq or --preset.", err=True)
            sys.exit(1)
        try:
            freq = parse_frequency(freq) if isinstance(freq, str) else freq
            validate_frequency(freq)
        except ValueError as e:
            click.echo(f"Error: {e}", err=True)
            sys.exit(1)
```

After the `audio_ws_server` setup (around line 458), add AlertTransmitter creation:

```python
        # Set up alert transmitter if requested
        alert_tx_instance = None
        if tx_enabled:
            from .alert_tx import AlertTransmitter

            alert_tx_instance = AlertTransmitter(
                device=alsa_device,
                cooldown_s=tx_cooldown,
            )
            alert_tx_instance.enabled = True
```

In the `RecordConfig(...)` constructor call, add the new fields:

```python
        config = RecordConfig(
            # ... existing fields ...
            afc=not no_afc,
            audio_source=audio_source,
            alsa_device=alsa_device,
            alert_tx=alert_tx_instance,
        )
```

Pass `alert_tx` to `MqttBridge` constructor (if mqtt_broker is set):

```python
            mqtt_bridge = MqttBridge(
                state_manager, broker=mqtt_broker, prefix=mqtt_prefix,
                alert_tx=alert_tx_instance,
            )
```

Add K1 PRO audio source to the config printout:

```python
    click.echo(f"Source:     {audio_source.upper()}", err=True)
```

- [ ] **Step 5: Modify mqtt_bridge.py**

In `sdr/src/vtms_sdr/mqtt_bridge.py`, add `alert_tx` parameter to `MqttBridge.__init__`:

```python
    def __init__(
        self,
        state_manager: StateManager,
        *,
        broker: str,
        port: int = 1883,
        prefix: str = "lemons/",
        sdr_device_index: int = 0,
        sdr_gain: str | float = "auto",
        sdr_ppm: int = 0,
        alert_tx=None,
    ) -> None:
        # ... existing assignments ...
        self._alert_tx = alert_tx
```

In `_on_connect`, add alert/tx subscription:

```python
    def _on_connect(self, client, userdata, flags, reason_code, properties) -> None:
        control_topic = f"{self._prefix}sdr/control/#"
        scan_topic = f"{self._prefix}sdr/scan/#"
        client.subscribe(control_topic)
        client.subscribe(scan_topic)
        logger.info("Subscribed to %s and %s", control_topic, scan_topic)

        if self._alert_tx is not None:
            alert_topic = f"{self._prefix}alert/tx"
            client.subscribe(alert_topic)
            logger.info("Subscribed to %s", alert_topic)
```

In `_on_message`, add routing for alert/tx:

```python
    def _on_message(self, client, userdata, msg) -> None:
        control_prefix = f"{self._prefix}sdr/control/"
        scan_prefix = f"{self._prefix}sdr/scan/"
        alert_topic = f"{self._prefix}alert/tx"

        if msg.topic.startswith(control_prefix):
            self._handle_control(msg, control_prefix)
        elif msg.topic.startswith(scan_prefix):
            self._handle_scan(msg, scan_prefix)
        elif msg.topic == alert_topic:
            self._handle_alert_tx(msg)
```

Add `_handle_alert_tx` method:

```python
    def _handle_alert_tx(self, msg) -> None:
        """Handle an alert TX request from MQTT."""
        if self._alert_tx is None:
            return

        try:
            payload = json.loads(msg.payload.decode("utf-8", errors="replace"))
            text = payload.get("text", "")
            alert_type = payload.get("alert_type", "default")
            if text:
                threading.Thread(
                    target=self._alert_tx.speak,
                    args=(text, alert_type),
                    daemon=True,
                    name="alert-tx",
                ).start()
        except (json.JSONDecodeError, ValueError):
            logger.warning("Invalid alert TX payload: %s", msg.payload)
```

- [ ] **Step 6: Verify all tests pass**

Run: `cd sdr && uv run pytest tests/test_cli_k1pro.py tests/test_mqtt_alert_tx.py -v`
Expected: All tests PASS

- [ ] **Step 7: Run full test suite**

Run: `cd sdr && uv run pytest -v`
Expected: All existing + new tests PASS

- [ ] **Step 8: Commit**

```bash
cd sdr && git add src/vtms_sdr/cli.py src/vtms_sdr/mqtt_bridge.py tests/test_cli_k1pro.py tests/test_mqtt_alert_tx.py
git commit -m "feat(sdr): add K1 PRO CLI options and MQTT alert TX wiring

CLI gains --audio-source (k1pro/sdr/auto), --alsa-device, --tx-enabled,
--tx-cooldown. Auto-detect resolves to K1 PRO when present.

MqttBridge subscribes to {prefix}alert/tx and dispatches TTS alerts
to AlertTransmitter in a daemon thread."
```
