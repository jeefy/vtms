"""Demodulation engines for FM, AM, and SSB signals.

Each demodulator takes raw IQ samples from the SDR and produces
mono audio samples at 48 kHz suitable for recording.
"""

from __future__ import annotations

import logging
from abc import ABC, abstractmethod

import numpy as np
from scipy.signal import butter, decimate, firwin, lfilter, sosfilt

__all__ = [
    "AUDIO_SAMPLE_RATE",
    "AMDemodulator",
    "Demodulator",
    "FMDemodulator",
    "SSBDemodulator",
    "WBFMDemodulator",
]

logger = logging.getLogger(__name__)


# Output audio sample rate
AUDIO_SAMPLE_RATE = 48_000


class Demodulator(ABC):
    """Base class for signal demodulators.

    Factory method:
        demod = Demodulator.create("fm", sample_rate=2_400_000)
    """

    def __init__(self, sample_rate: int):
        """Initialize demodulator.

        Args:
            sample_rate: Input IQ sample rate in samples/second.
        """
        self.sample_rate = sample_rate
        self.audio_rate = AUDIO_SAMPLE_RATE
        self.channel_power_db: float = -100.0
        self._setup_filters()

    def _update_channel_power(self, filtered: np.ndarray) -> None:
        """Compute narrowband channel power from post-filter IQ samples.

        Updates :attr:`channel_power_db` in-place so the session layer can
        read it after each :meth:`demodulate` call.
        """
        channel_power = float(np.mean(np.abs(filtered) ** 2))
        if channel_power > 0:
            self.channel_power_db = float(10.0 * np.log10(channel_power))
        else:
            self.channel_power_db = -100.0

    @abstractmethod
    def _setup_filters(self) -> None:
        """Set up DSP filters for this demodulation mode."""

    @abstractmethod
    def demodulate(self, iq_samples: np.ndarray) -> np.ndarray:
        """Demodulate IQ samples into audio samples.

        Args:
            iq_samples: Complex64 numpy array of IQ samples.

        Returns:
            Float32 numpy array of audio samples at 48 kHz.
        """

    @staticmethod
    def create(mode: str, sample_rate: int, **kwargs) -> Demodulator:
        """Factory method to create the appropriate demodulator.

        Args:
            mode: Modulation type ('fm', 'am', or 'ssb').
            sample_rate: Input IQ sample rate.
            **kwargs: Extra keyword arguments forwarded to the demodulator
                constructor.  Currently only :class:`FMDemodulator` accepts
                ``afc_enabled`` (bool).

        Returns:
            Configured Demodulator instance.

        Raises:
            ValueError: If mode is not recognized.
        """
        mode = mode.lower().strip()
        if mode == "fm":
            fm_kwargs = {}
            if "afc_enabled" in kwargs:
                fm_kwargs["afc_enabled"] = kwargs["afc_enabled"]
            return FMDemodulator(sample_rate, **fm_kwargs)
        elif mode == "wbfm":
            return WBFMDemodulator(sample_rate)
        elif mode == "am":
            return AMDemodulator(sample_rate)
        elif mode == "ssb":
            return SSBDemodulator(sample_rate)
        else:
            raise ValueError(
                f"Unknown modulation '{mode}'. Supported: fm, wbfm, am, ssb"
            )

    @property
    def name(self) -> str:
        """Human-readable name of this demodulation mode."""
        return self.__class__.__name__.replace("Demodulator", "").upper()

    def _multi_decimate(self, signal: np.ndarray, factor: int) -> np.ndarray:
        """Decimate in multiple stages if factor is large."""
        result = signal
        remaining = factor

        while remaining > 1:
            if remaining > 13:
                stage_factor = 10 if remaining % 10 == 0 else min(remaining, 13)
            else:
                stage_factor = remaining

            if len(result) > stage_factor:
                result = decimate(result, stage_factor, ftype="fir")
            remaining //= stage_factor

            if remaining <= 0:
                break

        return result


class FMDemodulator(Demodulator):
    """Narrowband FM demodulator for two-way radio voice (Baofeng, GMRS, etc.).

    Designed for NBFM signals with ±5 kHz deviation (wide) or ±2.5 kHz
    (narrow). Uses the standard quadrature demodulation approach
    matching GNU Radio's ``analog.nbfm_rx``.

    DSP chain:
        IQ input
        -> decimate to intermediate rate (48 ksps)
        -> DC offset removal (IIR high-pass on I and Q)
        -> AFC (automatic frequency correction — detects and corrects
           frequency offset from uncalibrated RTL-SDR PPM error)
        -> channel filter (±8 kHz, isolates NBFM signal)
        -> FM discriminator with proper gain scaling
        -> de-emphasis filter (75 µs time constant)
        -> high-pass filter at 300 Hz (removes CTCSS sub-tones)
        -> AGC (automatic gain control)
        -> soft-clip to [-1, 1]
        -> audio output at 48 kHz
    """

    # NBFM parameters
    _MAX_DEVIATION = 5_000  # Hz, ±5 kHz for wide NBFM (Baofeng default)
    _CHANNEL_CUTOFF = 8_000  # Hz, one-sided — tighter than 25 kHz channel spacing
    # to reject out-of-band noise (Carson BW = 2×(5k+3k) = 16 kHz)
    _DEEMPH_TAU = 75e-6  # 75 µs de-emphasis (light shaping; NBFM radios rarely pre-emphasise)
    _CTCSS_HP_CUTOFF = 300  # Hz, high-pass to remove CTCSS sub-tones
    # AGC parameters
    _AGC_TARGET_RMS = 0.25  # Target RMS level for voice audio
    _AGC_ATTACK_TIME = 0.05  # Seconds — fast attack to catch voice onset
    _AGC_RELEASE_TIME = 0.4  # Seconds — slow release for natural sound
    _AGC_MAX_GAIN = 10.0  # Maximum amplification
    _AGC_MIN_GAIN = 0.5  # Minimum amplification (don't fully mute)
    _AGC_NOISE_GATE_RMS = 0.02  # Below this RMS, don't increase gain (noise gate)
    # AFC (automatic frequency correction) parameters
    _AFC_SEARCH_BW = 20_000  # Hz, search range (±20 kHz covers ~43 PPM at 462 MHz)
    _AFC_UPDATE_ALPHA = 0.3  # Smoothing factor for offset updates
    _AFC_MIN_SNR_DB = 6.0  # Minimum SNR to trust a peak (avoids locking on noise)
    _AFC_LOG_THRESHOLD = 1_000  # Hz, log when offset changes by more than this

    def __init__(self, sample_rate: int, *, afc_enabled: bool = True):
        """Initialize FM demodulator.

        Args:
            sample_rate: Input IQ sample rate in samples/second.
            afc_enabled: Enable automatic frequency correction.  When True
                (default), the demodulator detects and corrects frequency
                offsets caused by uncalibrated RTL-SDR PPM error, so the
                signal stays centered in the channel filter even without
                manual PPM calibration.
        """
        self._afc_enabled = afc_enabled
        super().__init__(sample_rate)

    @staticmethod
    def _plan_decimation_stages(factor: int) -> list[int]:
        """Break a large decimation factor into stages (each ≤ 13)."""
        stages: list[int] = []
        remaining = factor
        while remaining > 1:
            if remaining > 13:
                stage = 10 if remaining % 10 == 0 else min(remaining, 13)
            else:
                stage = remaining
            stages.append(stage)
            remaining //= stage
        return stages

    def _setup_filters(self) -> None:
        # --- Stateful decimation to 48 ksps ---
        # Pre-design anti-alias FIR filters for each decimation stage and
        # maintain filter state (zi) across blocks to avoid click artifacts
        # at block boundaries.  The old scipy.decimate() was stateless,
        # causing a click every 109 ms (once per SDR read block).
        self._decimation_factor = self.sample_rate // self.audio_rate
        if self._decimation_factor < 1:
            self._decimation_factor = 1

        self._decim_stages = self._plan_decimation_stages(self._decimation_factor)
        # Pre-compute FIR anti-alias filter + zero-initialised state for each stage.
        # scipy.decimate uses a 20*factor+1 tap FIR by default; we match that.
        self._decim_filters: list[np.ndarray] = []
        self._decim_zi_i: list[np.ndarray] = []
        self._decim_zi_q: list[np.ndarray] = []
        self._decim_phase: list[int] = []  # sample phase for consistent downsampling
        for stage in self._decim_stages:
            n_taps = 20 * stage + 1
            h = firwin(n_taps, 1.0 / stage)
            self._decim_filters.append(h)
            self._decim_zi_i.append(np.zeros(n_taps - 1))
            self._decim_zi_q.append(np.zeros(n_taps - 1))
            self._decim_phase.append(0)

        # --- DC blocking filter (IIR high-pass at ~10 Hz) ---
        # RTL-SDR dongles have a DC spike at center frequency.
        # Single-pole IIR: y[n] = x[n] - x[n-1] + α·y[n-1]
        # α = (1 - sin(ω₀)) / cos(ω₀) where ω₀ = 2π·f₀/fs
        # At the post-decimation rate of 48 kHz, 10 Hz cutoff:
        w0 = 2.0 * np.pi * 10.0 / self.audio_rate
        self._dc_alpha = (1.0 - np.sin(w0)) / np.cos(w0)
        # lfilter coefficients: y[n] = x[n] - x[n-1] + α·y[n-1]
        self._dc_b = np.array([1.0, -1.0])
        self._dc_a = np.array([1.0, -self._dc_alpha])
        # Stateful filter initial conditions (one zi value per channel)
        self._dc_zi_i = np.zeros(1)
        self._dc_zi_q = np.zeros(1)

        # --- Channel isolation filter at 48 ksps ---
        # Cutoff at 8 kHz (one-sided), sized to Carson's rule bandwidth:
        # BW = 2×(5000+3000) = 16 kHz → ±8 kHz rejects more noise than
        # the full 25 kHz channel spacing would.
        cutoff_norm = self._CHANNEL_CUTOFF / (self.audio_rate / 2)
        cutoff_norm = min(cutoff_norm, 0.99)
        self._channel_filter = firwin(101, cutoff_norm)
        self._channel_zi_i = np.zeros(100)  # filter state for I
        self._channel_zi_q = np.zeros(100)  # filter state for Q

        # --- FM discriminator gain ---
        # atan2 output is in radians [-π, +π] mapping to [-fs/2, +fs/2].
        # For NBFM with ±5 kHz deviation, the signal only occupies a
        # tiny fraction of that range. Scale to get [-1, +1] audio:
        #   gain = fs / (2π × max_deviation)
        # This matches GNU Radio's analog.quadrature_demod_cf gain.
        self._discriminator_gain = self.audio_rate / (2.0 * np.pi * self._MAX_DEVIATION)

        # --- De-emphasis filter (single-pole IIR) ---
        # y[n] = (1-α)·x[n] + α·y[n-1]
        # α = exp(-1 / (fs × τ))
        self._deemph_alpha = np.exp(-1.0 / (self.audio_rate * self._DEEMPH_TAU))
        self._deemph_b = np.array([1.0 - self._deemph_alpha])
        self._deemph_a = np.array([1.0, -self._deemph_alpha])
        self._deemph_zi = np.zeros(1)

        # --- CTCSS removal high-pass filter ---
        # Removes sub-audible CTCSS tones (67–254 Hz) from the audio.
        # 4th-order Butterworth IIR high-pass at 300 Hz.  The previous
        # 101-tap FIR only achieved -8 dB at 52 Hz; this IIR gives -60 dB.
        self._hp_sos = butter(
            4, self._CTCSS_HP_CUTOFF, btype="high", fs=self.audio_rate, output="sos"
        )
        self._hp_zi = np.zeros((self._hp_sos.shape[0], 2))

        # --- AGC state ---
        self._agc_gain = 3.0  # Initial gain (same as old fixed gain)
        self._prev_agc_gain = 3.0  # Previous block's gain for ramp interpolation

        # --- Block-boundary glitch repair ---
        # RTL-SDR drops samples between synchronous reads, causing IQ
        # phase discontinuities.  The channel filter (101 taps) smears
        # these into ~60-sample ringing artifacts that clip.
        # Strategy: save the last GLITCH_GUARD samples of each block as
        # clean audio.  At the start of the next block, if a glitch is
        # detected, replace the corrupted region with the held clean
        # audio and crossfade back to the new block once it settles.
        self._GLITCH_GUARD = 96  # samples to save/replace (≈ 2 ms @ 48 kHz)
        self._XFADE_LEN = 32  # crossfade ramp after the replaced region
        self._prev_audio_tail: np.ndarray | None = None
        self._prev_raw_iq: np.complex64 | None = None  # last raw IQ sample (pre-decimation)

        # Pre-HP audio tap for DCS/CTCSS decoders (set on each demodulate call)
        self.pre_hp_audio: np.ndarray | None = None

        # State for continuous demodulation across blocks
        self._prev_sample = np.complex64(0)

        # --- AFC (Automatic Frequency Correction) state ---
        # Tracks and corrects frequency offset from uncalibrated PPM error.
        # The NCO (numerically controlled oscillator) shifts the IQ signal
        # to center the detected signal in the channel filter passband.
        self.afc_offset_hz: float = 0.0  # Current smoothed offset estimate
        self._afc_phase: float = 0.0  # NCO phase accumulator (radians)
        self._afc_locked: bool = False  # True after first valid lock
        self._afc_last_logged: float = 0.0  # Last logged offset (for change detection)

    def _stateful_decimate_complex(self, iq: np.ndarray) -> np.ndarray:
        """Decimate complex IQ using stateful FIR filters (no block-edge clicks).

        Unlike ``scipy.decimate`` which is stateless (filter transients on every
        call produce audible clicks at block boundaries), this keeps filter ``zi``
        state and downsample phase across calls so the output is seamless.
        """
        real = np.real(iq).astype(np.float64)
        imag = np.imag(iq).astype(np.float64)
        for idx, (h, stage) in enumerate(
            zip(self._decim_filters, self._decim_stages)
        ):
            n_in = len(real)
            # Anti-alias filter with state preserved across blocks
            real, self._decim_zi_i[idx] = lfilter(h, 1.0, real, zi=self._decim_zi_i[idx])
            imag, self._decim_zi_q[idx] = lfilter(h, 1.0, imag, zi=self._decim_zi_q[idx])
            # Downsample with phase continuity across blocks
            phase = self._decim_phase[idx]
            real = np.asarray(real[phase::stage])
            imag = np.asarray(imag[phase::stage])
            # Compute starting phase for the next block so that sample
            # spacing across the boundary equals exactly ``stage``.
            self._decim_phase[idx] = (stage - (n_in - phase) % stage) % stage
        return (real + 1j * imag).astype(np.complex64)

    def demodulate(self, iq_samples: np.ndarray) -> np.ndarray:
        # Detect IQ discontinuity from dropped RTL-SDR samples BEFORE
        # the decimation/channel filters smear it into ringing.
        # At 2.4 Msps, max legitimate Δφ ≈ 0.013 rad/sample (±5 kHz dev).
        # A dropped-sample gap produces a much larger jump.
        _iq_glitch = False
        if self._prev_raw_iq is not None and len(iq_samples) > 0:
            jump = np.abs(np.angle(iq_samples[0] * np.conj(self._prev_raw_iq)))
            _iq_glitch = jump > 0.1  # ~8× max legitimate single-sample jump
        if len(iq_samples) > 0:
            self._prev_raw_iq = iq_samples[-1]

        # Stage 1: Decimate IQ to 48 ksps.
        if self._decimation_factor > 1:
            iq_down = self._stateful_decimate_complex(iq_samples)
        else:
            iq_down = iq_samples

        # Stage 2: DC offset removal on I and Q.
        i_data = np.real(iq_down).astype(np.float64)
        q_data = np.imag(iq_down).astype(np.float64)
        i_data, self._dc_zi_i = self._dc_block(i_data, self._dc_zi_i)
        q_data, self._dc_zi_q = self._dc_block(q_data, self._dc_zi_q)
        iq_dc_removed = (i_data + 1j * q_data).astype(np.complex64)

        # Stage 2.5: AFC — detect and correct frequency offset.
        # RTL-SDR dongles have uncalibrated PPM error that shifts the
        # signal outside the channel filter.  AFC finds the strongest
        # signal near center and shifts it back.
        if self._afc_enabled:
            raw_offset = self._estimate_freq_offset(iq_dc_removed)
            if raw_offset is not None:
                # Smooth the offset with an exponential moving average
                # to prevent jitter from block-to-block noise.
                self.afc_offset_hz += self._AFC_UPDATE_ALPHA * (
                    raw_offset - self.afc_offset_hz
                )
                if not self._afc_locked:
                    self._afc_locked = True
                    logger.info(
                        "AFC locked: correcting frequency offset of %+.0f Hz"
                        " (possible PPM error ~%.0f at this frequency)",
                        self.afc_offset_hz,
                        abs(self.afc_offset_hz) / (462.5e6 / 1e6),
                    )
                    self._afc_last_logged = self.afc_offset_hz
                elif (
                    abs(self.afc_offset_hz - self._afc_last_logged)
                    > self._AFC_LOG_THRESHOLD
                ):
                    logger.info(
                        "AFC update: frequency offset now %+.0f Hz",
                        self.afc_offset_hz,
                    )
                    self._afc_last_logged = self.afc_offset_hz

            # Always apply the current offset (even when no new estimate,
            # we keep correcting with the last known offset).
            if abs(self.afc_offset_hz) > 1.0:
                iq_dc_removed = self._apply_freq_shift(
                    iq_dc_removed, self.afc_offset_hz
                )

        # Stage 3: Channel filter (lowpass at 8 kHz).
        i_filt, self._channel_zi_i = lfilter(
            self._channel_filter,
            1.0,
            np.real(iq_dc_removed),
            zi=self._channel_zi_i,
        )
        q_filt, self._channel_zi_q = lfilter(
            self._channel_filter,
            1.0,
            np.imag(iq_dc_removed),
            zi=self._channel_zi_q,
        )
        filtered = np.asarray(i_filt + 1j * q_filt, dtype=np.complex64)
        self._update_channel_power(filtered)

        # Stage 4: FM discriminator with proper gain scaling.
        # Conjugate-multiply method: Δφ = angle(s[n] × conj(s[n-1]))
        delayed = np.empty_like(filtered)
        delayed[0] = self._prev_sample
        delayed[1:] = filtered[:-1]
        self._prev_sample = filtered[-1]

        phase_diff = np.angle(filtered * np.conj(delayed))
        audio = phase_diff * self._discriminator_gain

        # Stage 4b: Tail-region spike suppressor.
        # The RTL-SDR drops IQ samples between synchronous read_samples()
        # calls.  The gap appears near the END of each block (at
        # block_size - processing_delay, typically 80-95%).  The FM
        # discriminator converts this phase gap into a massive spike.
        # Only scan the last 20% of the block to avoid false positives
        # on legitimate high-deviation FM peaks in the body of the block.
        n = len(audio)
        tail_start = int(n * 0.8)
        tail = audio[tail_start:]
        spike_mask = np.abs(tail) > 3.0
        if np.any(spike_mask):
            spike_idx = tail_start + np.where(spike_mask)[0]
            lo = max(0, int(spike_idx[0]) - 48)
            hi = min(n, int(spike_idx[-1]) + 49)
            left = audio[lo - 1] if lo > 0 else 0.0
            right = audio[hi] if hi < n else 0.0
            audio[lo:hi] = np.linspace(left, right, hi - lo)

        # Stage 5: De-emphasis filter (75 µs).
        audio = self._apply_deemphasis(audio)

        # --- Tap: save pre-HP audio for DCS/CTCSS decoders ---
        self.pre_hp_audio = audio.copy().astype(np.float32)

        # Stage 6: High-pass filter to remove CTCSS sub-tones.
        audio, self._hp_zi = sosfilt(self._hp_sos, audio, zi=self._hp_zi)
        audio = np.asarray(audio)

        # Stage 7: AGC — adjust gain based on signal level.
        audio = self._apply_agc(audio)

        # Stage 8: Soft-clip to [-1, 1] using tanh to avoid hard
        # clipping distortion on over-deviated peaks.
        audio = np.tanh(audio)

        if np.any(~np.isfinite(audio)):
            logger.warning(
                "NaN/Inf detected in FM demodulator output, replacing with zeros"
            )
            audio = np.nan_to_num(audio, nan=0.0, posinf=0.0, neginf=0.0)

        # Stage 9: Glitch repair at block boundaries.
        # When a dropped-sample glitch is detected, replace the corrupted
        # start of this block with held clean audio from the previous
        # block's tail, then crossfade to the new (settled) audio.
        n = len(audio)
        guard = min(self._GLITCH_GUARD, n)
        fade = min(self._XFADE_LEN, n - guard)
        if _iq_glitch and self._prev_audio_tail is not None and guard > 0:
            # Hold previous block's clean audio through the corrupted region
            hold = min(guard, len(self._prev_audio_tail))
            audio[:hold] = self._prev_audio_tail[:hold]
            # Crossfade from held audio to settled new audio
            if fade > 0 and hold + fade <= n:
                w = np.linspace(0.0, 1.0, fade)
                blend_start = hold
                audio[blend_start:blend_start + fade] = (
                    self._prev_audio_tail[-1] * (1.0 - w)
                    + audio[blend_start:blend_start + fade] * w
                )
        # Always save the tail for the next block
        self._prev_audio_tail = audio[-guard:].copy() if guard > 0 else None

        return audio.astype(np.float32)

    def _estimate_freq_offset(self, iq: np.ndarray) -> float | None:
        """Estimate frequency offset of the strongest signal near center.

        Uses an FFT on the decimated IQ block to find the peak power
        within ±_AFC_SEARCH_BW of center.  Returns ``None`` when the
        peak does not exceed the noise floor by _AFC_MIN_SNR_DB (i.e.
        no signal is present, so we shouldn't update the offset).

        Args:
            iq: Complex IQ samples at audio_rate (48 ksps after decimation).

        Returns:
            Estimated frequency offset in Hz, or None if no reliable peak.
        """
        n = len(iq)
        if n < 16:
            return None

        # Power spectrum (FFT-based)
        spectrum = np.abs(np.fft.fft(iq)) ** 2
        freqs = np.fft.fftfreq(n, d=1.0 / self.audio_rate)

        # Mask to only search within ±AFC_SEARCH_BW
        mask = np.abs(freqs) <= self._AFC_SEARCH_BW
        if not np.any(mask):
            return None

        spectrum_masked = spectrum.copy()
        spectrum_masked[~mask] = 0.0

        peak_bin = int(np.argmax(spectrum_masked))
        peak_power = spectrum[peak_bin]

        # Estimate noise floor from the median of the full spectrum
        noise_floor = float(np.median(spectrum))
        if noise_floor <= 0:
            noise_floor = 1e-20

        snr_db = 10.0 * np.log10(peak_power / noise_floor)
        if snr_db < self._AFC_MIN_SNR_DB:
            return None

        return float(freqs[peak_bin])

    def _apply_freq_shift(self, iq: np.ndarray, offset_hz: float) -> np.ndarray:
        """Digitally shift IQ signal by -offset_hz to center the signal.

        Uses a numerically controlled oscillator (NCO) that maintains
        phase continuity across successive blocks via ``_afc_phase``.

        Args:
            iq: Complex IQ samples at audio_rate.
            offset_hz: Detected frequency offset to correct (positive means
                the signal is above center; we shift down by this amount).

        Returns:
            Frequency-shifted complex IQ samples.
        """
        n = len(iq)
        t = np.arange(n, dtype=np.float64) / self.audio_rate
        phase = 2.0 * np.pi * (-offset_hz) * t + self._afc_phase
        # Store the phase at the END of this block for continuity
        self._afc_phase = float(phase[-1]) % (2.0 * np.pi)
        nco = np.exp(1j * phase).astype(np.complex64)
        return iq * nco

    def _dc_block(
        self,
        data: np.ndarray,
        zi: np.ndarray,
    ) -> tuple[np.ndarray, np.ndarray]:
        """Apply DC blocking high-pass IIR filter (vectorized via lfilter).

        y[n] = x[n] - x[n-1] + α·y[n-1]
        """
        out, zi_out = lfilter(self._dc_b, self._dc_a, data, zi=zi)
        return out, zi_out

    def _apply_deemphasis(self, audio: np.ndarray) -> np.ndarray:
        """Apply single-pole de-emphasis IIR filter (vectorized via lfilter).

        y[n] = (1-α)·x[n] + α·y[n-1]
        """
        out, self._deemph_zi = lfilter(
            self._deemph_b, self._deemph_a, audio, zi=self._deemph_zi
        )
        return out

    def _apply_agc(self, audio: np.ndarray) -> np.ndarray:
        """Apply automatic gain control.

        Uses a slow envelope follower to track signal level and adjust
        gain to maintain a consistent output level. Includes a noise
        gate to prevent amplifying silence. Gain is ramped linearly
        across each block to prevent step-change clicks at boundaries.
        """
        rms = float(np.sqrt(np.mean(audio**2)))
        prev_gain = self._prev_agc_gain

        if rms < self._AGC_NOISE_GATE_RMS:
            # Below noise gate — apply current gain but don't increase it.
            # This prevents pumping up noise during silence.
            self._prev_agc_gain = self._agc_gain
            if abs(prev_gain - self._agc_gain) < 1e-6:
                return audio * self._agc_gain
            ramp = np.linspace(prev_gain, self._agc_gain, len(audio), dtype=np.float64)
            return audio * ramp

        # Compute desired gain to reach target RMS
        desired_gain = self._AGC_TARGET_RMS / (rms + 1e-10)
        desired_gain = np.clip(desired_gain, self._AGC_MIN_GAIN, self._AGC_MAX_GAIN)

        # Smooth gain change — fast attack, slow release
        block_duration = len(audio) / self.audio_rate
        if desired_gain < self._agc_gain:
            # Attack (signal got louder, reduce gain quickly)
            alpha = 1.0 - np.exp(-block_duration / self._AGC_ATTACK_TIME)
        else:
            # Release (signal got quieter, increase gain slowly)
            alpha = 1.0 - np.exp(-block_duration / self._AGC_RELEASE_TIME)

        self._agc_gain += alpha * (desired_gain - self._agc_gain)
        self._agc_gain = float(
            np.clip(self._agc_gain, self._AGC_MIN_GAIN, self._AGC_MAX_GAIN)
        )

        # Ramp gain from previous block's value to eliminate boundary clicks
        self._prev_agc_gain = self._agc_gain
        if abs(prev_gain - self._agc_gain) < 1e-6:
            return audio * self._agc_gain
        ramp = np.linspace(prev_gain, self._agc_gain, len(audio), dtype=np.float64)
        return audio * ramp

    def _multi_decimate_complex(self, signal: np.ndarray, factor: int) -> np.ndarray:
        """Decimate complex IQ signal in stages (I and Q independently)."""
        real = np.real(signal).astype(np.float64)
        imag = np.imag(signal).astype(np.float64)
        real = self._multi_decimate(real, factor)
        imag = self._multi_decimate(imag, factor)
        return (real + 1j * imag).astype(np.complex64)


class WBFMDemodulator(Demodulator):
    """Wideband FM demodulator for broadcast FM radio (88-108 MHz).

    Uses a two-stage decimation approach: IQ is first decimated to an
    intermediate rate (~240 ksps) that preserves the full ±75 kHz FM
    deviation, then the discriminator output is decimated to 48 kHz audio.

    DSP chain:
        IQ input (2.4 Msps)
        -> decimate to intermediate rate (240 ksps)
        -> DC offset removal
        -> channel filter (±100 kHz)
        -> FM discriminator (gain scaled for ±75 kHz)
        -> de-emphasis filter (75 µs)
        -> decimate to audio rate (48 kHz)
        -> AGC
        -> soft-clip to [-1, 1]
        -> mono audio output at 48 kHz
    """

    _MAX_DEVIATION = 75_000
    _CHANNEL_CUTOFF = 100_000
    _DEEMPH_TAU = 75e-6
    _AGC_TARGET_RMS = 0.25
    _AGC_ATTACK_TIME = 0.05
    _AGC_RELEASE_TIME = 0.4
    _AGC_MAX_GAIN = 10.0
    _AGC_MIN_GAIN = 0.5
    _AGC_NOISE_GATE_RMS = 0.02

    def _setup_filters(self) -> None:
        # --- Two-stage decimation plan ---
        # Stage 1 (IQ): sample_rate -> intermediate_rate  (e.g. 2.4M -> 240k)
        # Stage 2 (audio): intermediate_rate -> 48k
        self._intermediate_rate = self.sample_rate
        self._iq_decimation = 1
        self._audio_decimation = 1

        total_dec = self.sample_rate // self.audio_rate
        if total_dec > 1:
            # Pick IQ decimation so intermediate rate is ≥200 ksps
            for iq_dec in range(total_dec, 0, -1):
                if total_dec % iq_dec == 0:
                    irate = self.sample_rate // iq_dec
                    if irate >= 200_000:
                        self._iq_decimation = iq_dec
                        self._audio_decimation = total_dec // iq_dec
                        self._intermediate_rate = irate
                        break

        # --- DC blocking filter at intermediate rate ---
        w0 = 2.0 * np.pi * 10.0 / self._intermediate_rate
        self._dc_alpha = (1.0 - np.sin(w0)) / np.cos(w0)
        self._dc_b = np.array([1.0, -1.0])
        self._dc_a = np.array([1.0, -self._dc_alpha])
        self._dc_zi_i = np.zeros(1)
        self._dc_zi_q = np.zeros(1)

        # --- Channel filter at intermediate rate (±100 kHz) ---
        cutoff_norm = self._CHANNEL_CUTOFF / (self._intermediate_rate / 2)
        cutoff_norm = min(cutoff_norm, 0.99)
        self._channel_filter = firwin(101, cutoff_norm)
        self._channel_zi_i = np.zeros(100)
        self._channel_zi_q = np.zeros(100)

        # --- FM discriminator gain (scaled for ±75 kHz) ---
        self._discriminator_gain = self._intermediate_rate / (
            2.0 * np.pi * self._MAX_DEVIATION
        )

        # --- De-emphasis filter at intermediate rate ---
        self._deemph_alpha = np.exp(-1.0 / (self._intermediate_rate * self._DEEMPH_TAU))
        self._deemph_b = np.array([1.0 - self._deemph_alpha])
        self._deemph_a = np.array([1.0, -self._deemph_alpha])
        self._deemph_zi = np.zeros(1)

        # --- AGC state ---
        self._agc_gain = 3.0
        self._prev_agc_gain = 3.0

        self.pre_hp_audio: np.ndarray | None = None
        self._prev_sample = np.complex64(0)

    def demodulate(self, iq_samples: np.ndarray) -> np.ndarray:
        # Stage 1: Decimate IQ to intermediate rate (~240 ksps).
        if self._iq_decimation > 1:
            iq_down = self._multi_decimate_complex(iq_samples, self._iq_decimation)
        else:
            iq_down = iq_samples

        # Stage 2: DC offset removal.
        i_data = np.real(iq_down).astype(np.float64)
        q_data = np.imag(iq_down).astype(np.float64)
        i_data, self._dc_zi_i = lfilter(
            self._dc_b, self._dc_a, i_data, zi=self._dc_zi_i
        )
        q_data, self._dc_zi_q = lfilter(
            self._dc_b, self._dc_a, q_data, zi=self._dc_zi_q
        )
        iq_dc_removed = (i_data + 1j * q_data).astype(np.complex64)

        # Stage 3: Channel filter (±100 kHz).
        i_filt, self._channel_zi_i = lfilter(
            self._channel_filter,
            1.0,
            np.real(iq_dc_removed),
            zi=self._channel_zi_i,
        )
        q_filt, self._channel_zi_q = lfilter(
            self._channel_filter,
            1.0,
            np.imag(iq_dc_removed),
            zi=self._channel_zi_q,
        )
        filtered = np.asarray(i_filt + 1j * q_filt, dtype=np.complex64)
        self._update_channel_power(filtered)

        # Stage 4: FM discriminator.
        delayed = np.empty_like(filtered)
        delayed[0] = self._prev_sample
        delayed[1:] = filtered[:-1]
        self._prev_sample = filtered[-1]

        phase_diff = np.angle(filtered * np.conj(delayed))
        audio = phase_diff * self._discriminator_gain

        # Tail-region spike suppressor (same as FMDemodulator stage 4b)
        n_wb = len(audio)
        tail_start_wb = int(n_wb * 0.8)
        tail_wb = audio[tail_start_wb:]
        spike_mask_wb = np.abs(tail_wb) > 3.0
        if np.any(spike_mask_wb):
            spike_idx_wb = tail_start_wb + np.where(spike_mask_wb)[0]
            lo_wb = max(0, int(spike_idx_wb[0]) - 48)
            hi_wb = min(n_wb, int(spike_idx_wb[-1]) + 49)
            left_wb = audio[lo_wb - 1] if lo_wb > 0 else 0.0
            right_wb = audio[hi_wb] if hi_wb < n_wb else 0.0
            audio[lo_wb:hi_wb] = np.linspace(left_wb, right_wb, hi_wb - lo_wb)

        # Stage 5: De-emphasis.
        audio, self._deemph_zi = lfilter(
            self._deemph_b, self._deemph_a, audio, zi=self._deemph_zi
        )
        audio = np.asarray(audio)

        self.pre_hp_audio = audio.copy().astype(np.float32)

        # Stage 6: Decimate audio to 48 kHz.
        if self._audio_decimation > 1:
            audio = self._multi_decimate(audio, self._audio_decimation)

        # Stage 7: AGC.
        audio = self._apply_agc(audio)

        # Stage 8: Soft-clip using tanh.
        audio = np.tanh(audio)

        if np.any(~np.isfinite(audio)):
            logger.warning(
                "NaN/Inf detected in WBFM demodulator output, replacing with zeros"
            )
            audio = np.nan_to_num(audio, nan=0.0, posinf=0.0, neginf=0.0)

        return audio.astype(np.float32)

    def _apply_agc(self, audio: np.ndarray) -> np.ndarray:
        rms = float(np.sqrt(np.mean(audio**2)))
        prev_gain = self._prev_agc_gain

        if rms < self._AGC_NOISE_GATE_RMS:
            self._prev_agc_gain = self._agc_gain
            if abs(prev_gain - self._agc_gain) < 1e-6:
                return audio * self._agc_gain
            ramp = np.linspace(prev_gain, self._agc_gain, len(audio), dtype=np.float64)
            return audio * ramp

        desired_gain = self._AGC_TARGET_RMS / (rms + 1e-10)
        desired_gain = np.clip(desired_gain, self._AGC_MIN_GAIN, self._AGC_MAX_GAIN)

        block_duration = len(audio) / self.audio_rate
        if desired_gain < self._agc_gain:
            alpha = 1.0 - np.exp(-block_duration / self._AGC_ATTACK_TIME)
        else:
            alpha = 1.0 - np.exp(-block_duration / self._AGC_RELEASE_TIME)

        self._agc_gain += alpha * (desired_gain - self._agc_gain)
        self._agc_gain = float(
            np.clip(self._agc_gain, self._AGC_MIN_GAIN, self._AGC_MAX_GAIN)
        )

        self._prev_agc_gain = self._agc_gain
        if abs(prev_gain - self._agc_gain) < 1e-6:
            return audio * self._agc_gain
        ramp = np.linspace(prev_gain, self._agc_gain, len(audio), dtype=np.float64)
        return audio * ramp

    def _multi_decimate_complex(self, signal: np.ndarray, factor: int) -> np.ndarray:
        real = np.real(signal).astype(np.float64)
        imag = np.imag(signal).astype(np.float64)
        real = self._multi_decimate(real, factor)
        imag = self._multi_decimate(imag, factor)
        return (real + 1j * imag).astype(np.complex64)


class AMDemodulator(Demodulator):
    """AM envelope demodulator.

    Uses envelope detection (magnitude of analytic signal) to
    recover audio from AM signals. Works for standard AM broadcast
    and aviation band.

    DSP chain: IQ -> bandpass -> envelope (abs) -> DC removal -> decimate -> audio
    """

    # AGC constants (same as FM)
    _AGC_TARGET_RMS = 0.25
    _AGC_ATTACK_TIME = 0.05
    _AGC_RELEASE_TIME = 0.4
    _AGC_MAX_GAIN = 10.0
    _AGC_MIN_GAIN = 0.5
    _AGC_NOISE_GATE_RMS = 0.02

    def _setup_filters(self) -> None:
        # AM channel bandwidth ~10 kHz
        channel_bw = 10_000
        cutoff = channel_bw / self.sample_rate
        cutoff = min(cutoff, 0.99)
        self._channel_filter = firwin(101, cutoff)
        self._channel_zi = np.zeros(100)  # 101 taps - 1

        self._decimation_factor = self.sample_rate // self.audio_rate

        # DC removal at audio rate (48 kHz) where a 100 Hz HP is
        # effective.  The old approach applied the HP at 2.4 Msps where
        # 100/2400000 normalized cutoff was too small for a 101-tap FIR.
        hp_cutoff = 100 / self.audio_rate
        hp_cutoff = max(hp_cutoff, 0.001)
        self._dc_filter = firwin(101, hp_cutoff, pass_zero=False)
        self._dc_zi = np.zeros(100)

        # AGC state
        self._agc_gain = 3.0
        self._prev_agc_gain = 3.0

    def _apply_agc(self, audio: np.ndarray) -> np.ndarray:
        """AGC with gain ramp (same as FM demodulator)."""
        rms = float(np.sqrt(np.mean(audio**2)))
        prev_gain = self._prev_agc_gain

        if rms < self._AGC_NOISE_GATE_RMS:
            self._prev_agc_gain = self._agc_gain
            if abs(prev_gain - self._agc_gain) < 1e-6:
                return audio * self._agc_gain
            ramp = np.linspace(prev_gain, self._agc_gain, len(audio), dtype=np.float64)
            return audio * ramp

        desired_gain = self._AGC_TARGET_RMS / (rms + 1e-10)
        desired_gain = np.clip(desired_gain, self._AGC_MIN_GAIN, self._AGC_MAX_GAIN)

        block_duration = len(audio) / self.audio_rate
        if desired_gain < self._agc_gain:
            alpha = 1.0 - np.exp(-block_duration / self._AGC_ATTACK_TIME)
        else:
            alpha = 1.0 - np.exp(-block_duration / self._AGC_RELEASE_TIME)

        self._agc_gain += alpha * (desired_gain - self._agc_gain)
        self._agc_gain = float(
            np.clip(self._agc_gain, self._AGC_MIN_GAIN, self._AGC_MAX_GAIN)
        )

        self._prev_agc_gain = self._agc_gain
        if abs(prev_gain - self._agc_gain) < 1e-6:
            return audio * self._agc_gain
        ramp = np.linspace(prev_gain, self._agc_gain, len(audio), dtype=np.float64)
        return audio * ramp

    def demodulate(self, iq_samples: np.ndarray) -> np.ndarray:
        # Apply channel filter (stateful across blocks)
        filtered, self._channel_zi = lfilter(
            self._channel_filter, 1.0, iq_samples, zi=self._channel_zi
        )
        filtered = np.asarray(filtered)
        self._update_channel_power(filtered)

        # AM envelope detection: magnitude of complex signal
        envelope = np.abs(filtered).astype(np.float64)

        # Decimate to audio rate FIRST, then process at 48 kHz
        if self._decimation_factor > 1:
            audio = self._multi_decimate(envelope, self._decimation_factor)
        else:
            audio = envelope

        # Remove DC (carrier) at audio rate where the HP filter works
        audio, self._dc_zi = lfilter(self._dc_filter, 1.0, audio, zi=self._dc_zi)
        audio = np.asarray(audio)

        # AGC — normalize voice level after carrier removal
        audio = self._apply_agc(audio)

        # Soft-clip to [-1, 1] using tanh to avoid hard clipping distortion.
        audio = np.tanh(audio)

        if np.any(~np.isfinite(audio)):
            logger.warning(
                "NaN/Inf detected in AM demodulator output, replacing with zeros"
            )
            audio = np.nan_to_num(audio, nan=0.0, posinf=0.0, neginf=0.0)

        return audio.astype(np.float32)


class SSBDemodulator(Demodulator):
    """Single Sideband (SSB) demodulator for amateur radio.

    Demodulates upper sideband (USB) by default, which is standard
    for VHF/UHF SSB. Uses frequency shifting and filtering to
    extract the sideband.

    DSP chain: IQ -> freq shift -> lowpass (3kHz) -> take real -> decimate -> audio
    """

    def __init__(self, sample_rate: int, sideband: str = "usb"):
        """Initialize SSB demodulator.

        Args:
            sample_rate: Input IQ sample rate.
            sideband: 'usb' for upper sideband, 'lsb' for lower.
        """
        self.sideband = sideband.lower()
        self._sample_count = 0
        super().__init__(sample_rate)

    def _setup_filters(self) -> None:
        # SSB voice bandwidth: 300 Hz - 3000 Hz
        ssb_bw = 3_000
        cutoff = ssb_bw / self.sample_rate
        cutoff = min(cutoff, 0.99)
        self._ssb_filter = firwin(201, cutoff)
        self._ssb_zi = np.zeros(200)  # 201 taps - 1

        self._decimation_factor = self.sample_rate // self.audio_rate

    def demodulate(self, iq_samples: np.ndarray) -> np.ndarray:
        n_samples = len(iq_samples)

        # For USB: the signal of interest is above the carrier (center freq)
        # For LSB: below the carrier
        # Apply a small frequency shift to center the sideband
        if self.sideband == "lsb":
            shift_freq = -1500  # Center of LSB passband
        else:
            shift_freq = 1500  # Center of USB passband

        # Generate mixing signal
        t = np.arange(self._sample_count, self._sample_count + n_samples)
        self._sample_count += n_samples
        mixer = np.exp(-2j * np.pi * shift_freq / self.sample_rate * t)

        # Shift frequency
        shifted = iq_samples * mixer.astype(np.complex64)

        # Lowpass filter to SSB bandwidth (stateful across blocks)
        filtered, self._ssb_zi = lfilter(
            self._ssb_filter, 1.0, shifted, zi=self._ssb_zi
        )
        filtered = np.asarray(filtered)
        self._update_channel_power(filtered)

        # Take real part (product detector)
        audio = np.real(filtered)

        # Decimate to audio rate
        if self._decimation_factor > 1:
            audio = self._multi_decimate(audio, self._decimation_factor)

        # Soft-clip to [-1, 1] using tanh to avoid hard clipping distortion.
        audio = np.tanh(audio)

        if np.any(~np.isfinite(audio)):
            logger.warning(
                "NaN/Inf detected in SSB demodulator output, replacing with zeros"
            )
            audio = np.nan_to_num(audio, nan=0.0, posinf=0.0, neginf=0.0)

        return audio.astype(np.float32)
