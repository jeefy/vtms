"""Recording session orchestration for vtms-sdr.

Extracts the core recording pipeline from the CLI into a reusable module.
"""

from __future__ import annotations

import logging
import queue as _queue
import time
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING

from .errors import SDRStreamError
from .utils import format_frequency

if TYPE_CHECKING:
    from .alert_tx import AlertTransmitter
    from .audio_ws import AudioWSServer
    from .monitor import AudioMonitor
    from .state import StateManager
    from .transcriber import Transcriber

logger = logging.getLogger(__name__)

__all__ = [
    "RecordConfig",
    "RecordingSession",
]


def _apply_control(action, value, sdr, recorder, demod_holder, sm, cfg):
    """Apply a single control command. Called from the streaming thread."""
    # Actions that change RTL-SDR hardware registers need a short
    # stabilisation delay so the device settles before the next read.
    _HW_ACTIONS = {"set_freq", "set_gain", "set_ppm", "autotune"}

    try:
        if action == "set_freq":
            freq_hz = int(float(value))
            sdr.set_center_freq(freq_hz)
            cfg.freq = freq_hz
            if sm:
                sm.update("freq", freq_hz)

        elif action == "set_gain":
            gain = "auto" if value == "auto" else float(value)
            sdr.set_gain(gain)
            cfg.gain = gain
            if sm:
                sm.update("gain", gain)

        elif action == "set_squelch":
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

        elif action == "set_ppm":
            ppm = int(value)
            sdr.set_ppm(ppm)
            cfg.ppm = ppm
            if sm:
                sm.update("ppm", ppm)

        elif action == "set_mod":
            from .demod import Demodulator

            mod = str(value).lower()
            demod_holder[0] = Demodulator.create(
                mod, sample_rate=sdr.sample_rate, afc_enabled=cfg.afc
            )
            cfg.mod = mod
            if sm:
                sm.update("mod", mod)

        elif action == "set_recording":
            recording = str(value).lower() in ("true", "1", "on")
            if recorder:
                if recording:
                    # Generate a new output file on resume so the user
                    # gets a fresh recording (the old file may have been
                    # deleted while paused).
                    from datetime import datetime

                    rec_dir = cfg.output_path.parent
                    rec_dir.mkdir(parents=True, exist_ok=True)
                    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
                    freq_str = format_frequency(cfg.freq).replace(" ", "").replace(".", "_")
                    new_path = rec_dir / f"recording_{freq_str}_{cfg.mod}_{ts}.wav"
                    recorder.rotate_file(new_path)
                    recorder.unpause()
                else:
                    recorder.pause()
            if sm:
                sm.update("recording", recording)

        elif action == "autotune":
            from .autotune import classify_signal
            from .demod import Demodulator

            if sm:
                sm.update("autotune_status", "Analyzing signal...")
            iq_block = sdr.read_samples()
            result = classify_signal(iq_block, sdr.sample_rate)

            # Apply gain
            sdr.set_gain(result.gain)
            cfg.gain = result.gain
            if sm:
                sm.update("gain", result.gain)

            # Apply squelch
            if recorder:
                recorder.squelch_db = result.squelch_db
            cfg.squelch_db = result.squelch_db
            if sm:
                sm.update("squelch_db", result.squelch_db)

            # Swap demodulator if modulation changed
            if result.modulation != cfg.mod:
                demod_holder[0] = Demodulator.create(
                    result.modulation,
                    sample_rate=sdr.sample_rate,
                    afc_enabled=cfg.afc,
                )
                cfg.mod = result.modulation
                if sm:
                    sm.update("mod", result.modulation)

            if sm:
                sm.update("autotune_status", result.summary())
            logger.info("Auto-tune applied: %s", result.summary())

        # Let the hardware settle after register-level changes so the
        # next read_samples() call doesn't hit a stale/transitional state.
        if action in _HW_ACTIONS:
            time.sleep(0.05)

    except Exception:
        logger.warning("Failed to apply control %s=%r", action, value, exc_info=True)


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


@dataclass
class RecordConfig:
    """Resolved configuration for a recording session."""

    freq: int
    mod: str
    output_path: Path
    audio_format: str
    duration: float | None = None
    gain: str | float = "auto"
    squelch_db: float = -30.0
    squelch_hold_s: float = 0.3
    device: int = 0
    ppm: int = 0
    transcriber: Transcriber | None = None
    monitor: AudioMonitor | None = None
    volume: float = 0.5
    label: str | None = None
    dcs_code: int | None = None
    state_manager: StateManager | None = None
    audio_ws: AudioWSServer | None = None
    reconnect_interval_s: float = 5.0
    max_reconnects: int = 0  # 0 = unlimited
    afc: bool = True  # Enable automatic frequency correction
    audio_source: str = "sdr"  # "k1pro" or "sdr"
    alsa_device: str | None = None
    alert_tx: AlertTransmitter | None = None


class RecordingSession:
    """Orchestrates an SDR recording session.

    Separates the recording pipeline from CLI concerns (Click parsing,
    preset resolution, output formatting).
    """

    def __init__(self, config: RecordConfig) -> None:
        self.config = config

    def run(self) -> dict:
        """Execute the recording session.

        Returns:
            Stats dict from the recorder with keys:
            file, audio_duration_sec, file_size_bytes.
        """
        cfg = self.config
        if cfg.audio_source == "k1pro":
            return self._run_k1pro()

        from .demod import Demodulator
        from .sdr import SDRDevice

        sm = cfg.state_manager
        cmd_queue = _queue.SimpleQueue()
        recorder_holder = [None]

        if sm is not None:
            sm.on_control(lambda action, value: cmd_queue.put((action, value)))

        reconnect_count = 0

        try:
            while True:
                try:
                    with SDRDevice(device_index=cfg.device) as sdr:
                        sdr.configure(center_freq=cfg.freq, gain=cfg.gain, ppm=cfg.ppm)

                        # Publish initial state through StateManager
                        if sm is not None:
                            sm.update("freq", cfg.freq)
                            sm.update("mod", cfg.mod)
                            sm.update("gain", cfg.gain)
                            sm.update("squelch_db", cfg.squelch_db)
                            sm.update("squelch_hold_s", cfg.squelch_hold_s)
                            sm.update("ppm", cfg.ppm)
                            sm.update("recording", True)
                            sm.update("status", "recording")

                        demod = Demodulator.create(
                            cfg.mod,
                            sample_rate=sdr.sample_rate,
                            afc_enabled=cfg.afc,
                        )
                        # Mutable holder so auto-tune can swap the demodulator
                        # mid-session from the audio_stream generator.
                        demod_holder = [demod]

                        if cfg.transcriber:
                            cfg.transcriber.write_log_header(
                                format_frequency(cfg.freq), cfg.mod
                            )

                        def audio_stream():
                            import numpy as np

                            # Track when signal was last above squelch for
                            # hold-time logic (keeps audio open briefly
                            # after signal drops to capture word tails).
                            last_above_t = 0.0
                            # Squelch crossfade state — prevents clicks at
                            # silence↔signal transitions.
                            _squelch_was_open = False
                            _FADE_LEN = 96  # ~2 ms @ 48 kHz
                            _last_signal_tail = np.float32(0.0)

                            for iq_block in sdr.stream():
                                # Drain pending control commands
                                while True:
                                    try:
                                        action, value = cmd_queue.get_nowait()
                                    except _queue.Empty:
                                        break
                                    _apply_control(
                                        action,
                                        value,
                                        sdr,
                                        recorder_holder[0],
                                        demod_holder,
                                        sm,
                                        cfg,
                                    )

                                audio = demod_holder[0].demodulate(iq_block)
                                channel_pwr = demod_holder[0].channel_power_db
                                now = time.monotonic()

                                if channel_pwr > cfg.squelch_db:
                                    last_above_t = now
                                squelch_open = (
                                    channel_pwr > cfg.squelch_db
                                    or (now - last_above_t) < cfg.squelch_hold_s
                                )

                                # --- Squelch crossfade ---
                                # Smooth the silence↔signal transitions to
                                # prevent hard-onset clicks at block boundaries.
                                n = len(audio)
                                fade = min(_FADE_LEN, n)
                                if squelch_open and not _squelch_was_open:
                                    # Fade-in: ramp first samples from 0→1
                                    ramp = np.linspace(
                                        0.0, 1.0, fade, dtype=np.float32
                                    )
                                    audio = audio.copy()
                                    audio[:fade] *= ramp
                                elif not squelch_open and _squelch_was_open:
                                    # Fade-out: ramp from last signal value→0
                                    # into the silence block
                                    audio = np.zeros_like(audio)
                                    ramp = np.linspace(
                                        _last_signal_tail, 0.0, fade,
                                        dtype=np.float32,
                                    )
                                    audio[:fade] = ramp
                                elif not squelch_open:
                                    audio = np.zeros_like(audio)

                                if squelch_open:
                                    _last_signal_tail = audio[-1] if n > 0 else np.float32(0.0)
                                _squelch_was_open = squelch_open

                                # Publish signal power to StateManager
                                if sm is not None:
                                    sm.update("signal_power", float(channel_pwr))
                                # Broadcast audio via WebSocket.
                                # Continuous frames maintain the browser's
                                # jitter buffer scheduling.
                                if cfg.audio_ws is not None:
                                    cfg.audio_ws.broadcast(audio.tobytes())
                                # Include pre-HP audio if the demodulator provides it
                                pre_hp = getattr(demod_holder[0], "pre_hp_audio", None)
                                if pre_hp is not None:
                                    yield (channel_pwr, audio, pre_hp)
                                else:
                                    yield (channel_pwr, audio)

                        if cfg.monitor:
                            stats = self._run_with_monitor(
                                cfg,
                                audio_stream,
                                sdr,
                                demod_holder,
                                recorder_holder=recorder_holder,
                            )
                        else:
                            stats = self._run_headless(
                                cfg,
                                audio_stream,
                                recorder_holder=recorder_holder,
                            )

                    return stats

                except (SDRStreamError, RuntimeError) as exc:
                    reconnect_count += 1
                    if cfg.max_reconnects > 0 and reconnect_count > cfg.max_reconnects:
                        logger.error(
                            "Max reconnect attempts (%d) exceeded, stopping",
                            cfg.max_reconnects,
                        )
                        break

                    logger.warning(
                        "SDR stream failed (attempt %d): %s — reconnecting in %.1fs",
                        reconnect_count,
                        exc,
                        cfg.reconnect_interval_s,
                    )
                    if sm is not None:
                        sm.update("status", "reconnecting")
                    time.sleep(cfg.reconnect_interval_s)

        except KeyboardInterrupt:
            logger.info("Recording interrupted by user")

        finally:
            # Publish stopped status before cleanup
            if sm is not None:
                sm.update("status", "stopped")
            if cfg.transcriber:
                cfg.transcriber.close()

        return {}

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

    def _run_headless(
        self, cfg: RecordConfig, audio_stream, recorder_holder=None
    ) -> dict:
        """Record without a TUI monitor."""
        from .recorder import AudioRecorder

        dcs_decoder = None
        if cfg.dcs_code is not None:
            from .dcs import DCSDecoder

            dcs_decoder = DCSDecoder(cfg.dcs_code)

        # Wire squelch state into StateManager for the web UI
        squelch_cb = None
        if cfg.state_manager is not None:
            sm = cfg.state_manager

            def squelch_cb(is_open: bool, power_db: float) -> None:
                sm.update("squelch_open", is_open)

        # Wire transcriber output to StateManager so transcriptions
        # reach the web UI via MQTT in headless mode.
        if cfg.transcriber is not None and cfg.state_manager is not None:
            _sm = cfg.state_manager

            def _transcription_cb(timestamp: str, label: str, text: str) -> None:
                display = f"[{label}] {text}" if label else text
                _sm.update("last_transcription", f"{timestamp} {display}")

            cfg.transcriber._ui_callback = _transcription_cb

        recorder = AudioRecorder(
            output_path=cfg.output_path,
            audio_format=cfg.audio_format,
            squelch_db=cfg.squelch_db,
            squelch_hold_s=cfg.squelch_hold_s,
            transcriber=cfg.transcriber,
            audio_monitor=cfg.monitor,
            dcs_decoder=dcs_decoder,
            squelch_callback=squelch_cb,
        )
        if recorder_holder is not None:
            recorder_holder[0] = recorder
        if cfg.alert_tx is not None:
            cfg.alert_tx.set_mute_callbacks(recorder.pause, recorder.unpause)
        return recorder.record(audio_stream(), duration=cfg.duration)

    def _run_with_monitor(
        self,
        cfg: RecordConfig,
        audio_stream,
        sdr_device=None,
        demod_holder=None,
        recorder_holder=None,
    ) -> dict:
        """Record with the TUI monitor UI."""
        from .monitor import MonitorUI
        from .recorder import AudioRecorder

        cfg.monitor.start()
        try:
            # Extract model_size from transcriber if available
            model_size = None
            if cfg.transcriber is not None:
                model_size = getattr(cfg.transcriber, "model_size", None)

            dcs_decoder = None
            if cfg.dcs_code is not None:
                from .dcs import DCSDecoder

                dcs_decoder = DCSDecoder(cfg.dcs_code)

            recorder = AudioRecorder(
                output_path=cfg.output_path,
                audio_format=cfg.audio_format,
                squelch_db=cfg.squelch_db,
                squelch_hold_s=cfg.squelch_hold_s,
                transcriber=cfg.transcriber,
                audio_monitor=cfg.monitor,
                dcs_decoder=dcs_decoder,
            )
            if recorder_holder is not None:
                recorder_holder[0] = recorder
            if cfg.alert_tx is not None:
                cfg.alert_tx.set_mute_callbacks(recorder.pause, recorder.unpause)

            monitor_ui = MonitorUI(
                freq=cfg.freq,
                mod=cfg.mod,
                output_path=cfg.output_path,
                squelch_db=cfg.squelch_db,
                audio_monitor=cfg.monitor,
                model_size=model_size,
                gain=cfg.gain,
                ppm=cfg.ppm,
                sdr_device=sdr_device,
                recorder=recorder,
                state_manager=cfg.state_manager,
            )

            # Wire callbacks after both objects are created
            recorder._squelch_callback = monitor_ui.update_squelch

            if cfg.transcriber is not None:
                cfg.transcriber._ui_callback = monitor_ui.add_transcription

            def autotune_stream():
                """Wraps audio_stream to intercept auto-tune requests."""
                from .autotune import classify_signal
                from .demod import Demodulator

                for item in audio_stream():
                    # Check if auto-tune was requested by the UI thread
                    if (
                        monitor_ui._autotune_requested
                        and sdr_device is not None
                        and demod_holder is not None
                    ):
                        monitor_ui._autotune_requested = False
                        try:
                            # Grab a fresh IQ block for analysis
                            iq_block = sdr_device.read_samples()
                            result = classify_signal(iq_block, sdr_device.sample_rate)

                            # Apply gain
                            sdr_device.set_gain(result.gain)
                            monitor_ui.gain = result.gain
                            if cfg.state_manager:
                                cfg.state_manager.update("gain", result.gain)

                            # Apply squelch
                            recorder.squelch_db = result.squelch_db
                            monitor_ui.squelch_db = result.squelch_db
                            if cfg.state_manager:
                                cfg.state_manager.update(
                                    "squelch_db", result.squelch_db
                                )

                            # Swap demodulator if modulation changed
                            if result.modulation != monitor_ui.mod:
                                demod_holder[0] = Demodulator.create(
                                    result.modulation,
                                    sample_rate=sdr_device.sample_rate,
                                    afc_enabled=cfg.afc,
                                )
                                monitor_ui.mod = result.modulation
                                if cfg.state_manager:
                                    cfg.state_manager.update("mod", result.modulation)

                            monitor_ui.set_autotune_status(result.summary())
                            logger.info("Auto-tune applied: %s", result.summary())

                        except Exception as e:
                            logger.warning("Auto-tune failed: %s", e)
                            monitor_ui.set_autotune_status(f"Auto-tune failed: {e}")

                    yield item

            def record_func():
                return recorder.record(
                    autotune_stream(),
                    duration=cfg.duration,
                    progress_callback=monitor_ui.update_progress,
                )

            return monitor_ui.launch(record_func)
        finally:
            cfg.monitor.stop()
