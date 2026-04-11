"""Audio recording: WAV output with squelch gating."""

from __future__ import annotations

import logging
import queue
import signal
import sys
import threading
import time
from collections.abc import Callable
from pathlib import Path
from typing import TYPE_CHECKING, Any, Generator

import numpy as np
import soundfile as sf

from .demod import AUDIO_SAMPLE_RATE

logger = logging.getLogger(__name__)

_WRITE_QUEUE_SIZE = 200

__all__ = [
    "AUDIO_SAMPLE_RATE",
    "AudioRecorder",
]


if TYPE_CHECKING:
    from .monitor import AudioMonitor
    from .transcriber import Transcriber


class AudioRecorder:
    """Records demodulated audio to WAV files.

    Supports squelch gating to suppress recording during silence,
    and graceful shutdown on Ctrl+C (SIGINT).
    """

    def __init__(
        self,
        output_path: str | Path,
        audio_format: str = "wav",
        sample_rate: int = AUDIO_SAMPLE_RATE,
        squelch_db: float = -30.0,
        squelch_hold_s: float = 0.3,
        transcriber: Transcriber | None = None,
        audio_monitor: AudioMonitor | None = None,
        dcs_decoder=None,
        squelch_callback: Callable[[bool, float], None] | None = None,
    ):
        """Initialize the audio recorder.

        Args:
            output_path: Path to the output audio file.
            audio_format: Output format (currently only 'wav').
            sample_rate: Audio sample rate (default: 48000).
            squelch_db: Squelch threshold in dB. Audio below this
                        level is not recorded. Use -100 to disable.
            squelch_hold_s: Time in seconds to keep squelch open after
                signal drops below threshold. Prevents clipping word
                tails on fading signals.
            transcriber: Optional Transcriber for live speech-to-text.
            audio_monitor: Optional AudioMonitor for live audio playback.
            dcs_decoder: Optional DCS decoder. When set, squelch requires
                both power threshold AND DCS code match to open.
            squelch_callback: Optional callback receiving (is_open, power_db)
                on each block for real-time squelch state reporting.
        """
        self.output_path = Path(output_path)
        self.audio_format = audio_format.lower()
        self.sample_rate = sample_rate
        self.squelch_db = squelch_db
        self.squelch_hold_s = squelch_hold_s
        self._transcriber = transcriber
        self._audio_monitor = audio_monitor
        self._dcs_decoder = dcs_decoder
        self._squelch_callback = squelch_callback

        self._stopped = threading.Event()
        self._paused = threading.Event()
        self._samples_written = 0
        self._start_time: float = 0.0
        self._original_sigint = None
        self._squelch_was_open = False
        self._last_above_time: float = 0.0
        self._progress_callback: Callable[[float, int, int], None] | None = None
        self._rotate_path: Path | None = None

        if self.audio_format not in ("wav",):
            raise ValueError(f"Unsupported format '{self.audio_format}'. Use 'wav'.")

    def pause(self) -> None:
        """Pause recording. Audio blocks are skipped but the loop continues."""
        self._paused.set()

    def unpause(self) -> None:
        """Resume recording after a pause."""
        self._paused.clear()

    def rotate_file(self, new_path: str | Path) -> None:
        """Request the writer to close the current file and open a new one.

        Takes effect on the next audio block. Safe to call from any thread.
        """
        self._rotate_path = Path(new_path)

    def stop(self) -> None:
        """Signal the recorder to stop after the current block."""
        self._stopped.set()

    @property
    def is_paused(self) -> bool:
        """Whether recording is currently paused."""
        return self._paused.is_set()

    def _install_signal_handler(self) -> None:
        """Install SIGINT handler for graceful shutdown.

        Only installs when called from the main thread. When recording
        runs in a background thread (e.g. with --monitor), the main
        thread handles signals and sets _stopped via the MonitorUI.
        """
        if threading.current_thread() is not threading.main_thread():
            return

        self._original_sigint = signal.getsignal(signal.SIGINT)

        def handler(signum, frame):
            logger.info("Stopping recording...")
            self._stopped.set()

        signal.signal(signal.SIGINT, handler)

    def _restore_signal_handler(self) -> None:
        """Restore original SIGINT handler."""
        if threading.current_thread() is not threading.main_thread():
            return

        if self._original_sigint is not None:
            signal.signal(signal.SIGINT, self._original_sigint)

    def _is_above_squelch(self, iq_power: float) -> bool:
        """Check if IQ signal power is above squelch threshold.

        Includes hold-time logic: once the signal rises above the
        threshold, squelch stays open for ``squelch_hold_s`` seconds
        after the signal drops below. This prevents clipping word
        endings on fading transmissions.

        Args:
            iq_power: Signal power in dB measured from raw IQ samples
                      (before demodulation).
        """
        if self.squelch_db <= -100:
            return True  # Squelch disabled

        now = time.monotonic()
        if iq_power > self.squelch_db:
            self._last_above_time = now
            return True

        # Hold window: stay open briefly after signal drops
        return (now - self._last_above_time) < self.squelch_hold_s

    def _process_squelch_and_transcribe(
        self, audio_block: np.ndarray, is_above: bool
    ) -> None:
        """Track squelch transitions and forward audio to the transcriber.

        Called once per audio block with the current squelch state.
        Fires on_squelch_open/on_audio_chunk/on_squelch_close callbacks
        on the transcriber when appropriate.
        """
        if self._transcriber is None:
            return

        now = time.time()

        if is_above and not self._squelch_was_open:
            # Squelch just opened
            self._squelch_was_open = True
            self._transcriber.on_squelch_open(now)
            self._transcriber.on_audio_chunk(audio_block)
        elif is_above and self._squelch_was_open:
            # Squelch still open - feed audio
            self._transcriber.on_audio_chunk(audio_block)
        elif not is_above and self._squelch_was_open:
            # Squelch just closed
            self._squelch_was_open = False
            self._transcriber.on_squelch_close(now)

    def record(
        self,
        audio_generator: Generator[tuple[Any, ...], None, None],
        duration: float | None = None,
        progress_callback: Callable[[float, int, int], None] | None = None,
    ) -> dict:
        """Record audio from a generator to file.

        Args:
            audio_generator: Yields float32 numpy arrays of audio samples.
            duration: Maximum recording duration in seconds (None = until Ctrl+C).
            progress_callback: Optional callback receiving (elapsed, samples_written,
                sample_rate) on each block. When provided, suppresses stderr progress.

        Returns:
            Dict with recording stats: samples_written, duration, file_size.
        """
        self._stopped.clear()
        self._samples_written = 0
        self._start_time = time.time()
        self._progress_callback = progress_callback
        self._install_signal_handler()

        try:
            return self._record_wav(audio_generator, duration)
        finally:
            self._restore_signal_handler()

    def _record_wav(
        self,
        audio_generator: Generator[tuple[Any, ...], None, None],
        duration: float | None,
    ) -> dict:
        """Record audio directly to WAV file."""
        wav_path = self.output_path
        if not wav_path.suffix:
            wav_path = wav_path.with_suffix(".wav")

        def _open_wav(path: Path) -> sf.SoundFile:
            return sf.SoundFile(
                str(path),
                mode="w",
                samplerate=self.sample_rate,
                channels=1,
                format="WAV",
                subtype="FLOAT",
            )

        wav_file = _open_wav(wav_path)
        write_queue: queue.Queue = queue.Queue(maxsize=_WRITE_QUEUE_SIZE)
        _ROTATE = object()  # sentinel

        def _writer_thread() -> None:
            nonlocal wav_file, wav_path
            while True:
                block = write_queue.get()
                if block is None:
                    break
                if block is _ROTATE:
                    # Close current file, open new one
                    wav_file.close()
                    new_path = self._rotate_path
                    if new_path is not None:
                        wav_path = new_path
                        self._rotate_path = None
                    wav_file = _open_wav(wav_path)
                    self._samples_written = 0
                    continue
                wav_file.write(block)

        writer = threading.Thread(target=_writer_thread, daemon=True)
        writer.start()

        try:
            for item in audio_generator:
                if self._stopped.is_set():
                    break

                # Unpack: support both (power, audio) and (power, audio, pre_hp_audio)
                if len(item) == 3:
                    iq_power, audio_block, pre_hp_audio = item
                else:
                    iq_power, audio_block = item
                    pre_hp_audio = None

                if duration is not None:
                    elapsed = time.time() - self._start_time
                    if elapsed >= duration:
                        break

                # Check for file rotation request
                if self._rotate_path is not None:
                    try:
                        write_queue.put_nowait(_ROTATE)
                    except queue.Full:
                        pass

                is_above = self._is_above_squelch(iq_power)

                # If DCS decoder is active, require DCS match too
                if self._dcs_decoder is not None and pre_hp_audio is not None:
                    self._dcs_decoder.process(pre_hp_audio)
                    if not self._dcs_decoder.is_matched:
                        is_above = False

                self._process_squelch_and_transcribe(audio_block, is_above)

                if self._squelch_callback is not None:
                    self._squelch_callback(is_above, float(iq_power))

                if not self._paused.is_set():
                    # audio_block arrives pre-gated from audio_stream()
                    # (crossfaded silence when squelch is closed).
                    try:
                        write_queue.put_nowait(audio_block.copy())
                    except queue.Full:
                        logger.warning("WAV write queue full; dropping audio block")
                    self._samples_written += len(audio_block)
                    if is_above and self._audio_monitor is not None:
                        self._audio_monitor.feed(audio_block)

                # Print progress
                self._print_progress()

        finally:
            write_queue.put(None)
            writer.join()
            wav_file.close()

        # Flush any remaining transcription buffer on stop
        if self._transcriber and self._squelch_was_open:
            self._transcriber.on_squelch_close(time.time())
            self._squelch_was_open = False

        sys.stderr.write("\n")  # Newline after progress
        return self._get_stats(wav_path)

    def _print_progress(self) -> None:
        """Print recording progress or invoke callback."""
        elapsed = time.time() - self._start_time

        if self._progress_callback is not None:
            self._progress_callback(elapsed, self._samples_written, self.sample_rate)
            return

        duration_str = time.strftime("%H:%M:%S", time.gmtime(elapsed))
        samples_sec = self._samples_written / self.sample_rate
        audio_str = time.strftime("%H:%M:%S", time.gmtime(samples_sec))

        sys.stderr.write(
            f"\rRecording: {duration_str} elapsed | "
            f"{audio_str} audio captured | "
            f"Squelch: {self.squelch_db:.0f} dB"
        )
        sys.stderr.flush()

    def _get_stats(self, file_path: Path) -> dict:
        """Return recording statistics."""
        file_size = file_path.stat().st_size if file_path.exists() else 0
        audio_duration = self._samples_written / self.sample_rate

        return {
            "file": str(file_path),
            "format": self.audio_format,
            "samples_written": self._samples_written,
            "audio_duration_sec": audio_duration,
            "file_size_bytes": file_size,
            "sample_rate": self.sample_rate,
        }
