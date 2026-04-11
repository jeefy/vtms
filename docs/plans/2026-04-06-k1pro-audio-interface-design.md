# APRS-K1 PRO Audio Interface Migration

**Date:** 2026-04-06
**Status:** Approved
**Goal:** Replace RTL-SDR demodulation with BTECH APRS-K1 PRO USB audio interface for monitoring, recording, and transcription. Add alert-triggered radio transmission. Retain RTL-SDR for frequency scanning only.

## Problem

The RTL-SDR → custom DSP chain produces persistent audio artifacts: block-boundary phase gaps from USB buffer discontinuities, filter ringing, AGC pumping, and mid-block spikes. These are fundamental to the synchronous `read_samples()` architecture and cannot be fully repaired in software. The radio's hardware demodulator produces clean audio that bypasses all of these issues.

## Architecture

Two audio devices on the base-pi:

```
APRS-K1 PRO (USB audio) ─── Monitor radio ─── Race frequency
  ├─ RX: ALSA capture → audio_stream → WebSocket + WAV + Whisper
  └─ TX: TTS alerts → ALSA playback → auto-PTT → radio transmits

RTL-SDR (retained) ─── Frequency scanning only
  └─ Scan command → sweep frequencies → report activity → results
```

### RX Data Flow

```
Radio speaker → K1 PRO → USB audio (ALSA) → audio_capture.py
  → 48kHz float32 PCM blocks (same interface as current demod output)
    → audio_stream() [squelch crossfade, silence-fill — unchanged]
      → AudioWSServer.broadcast() → browser SDRAudioPlayer
      → AudioRecorder → WAV file
      → Transcriber (Whisper) on squelch-gated segments
```

### TX Data Flow

```
Alert engine → MQTT "lemons/alert/tx" → alert_tx.py
  → pyttsx3 offline TTS → ALSA playback → K1 PRO
    → auto-PTT (cable detects outgoing audio, keys radio)
      → radio transmits on configured frequency
```

### Scanning (unchanged)

```
Web UI → MQTT "lemons/sdr/scan/start" → scanner.py → RTL-SDR sweep
  → MQTT "lemons/sdr/scan/results" → Web UI ScanResults
```

## New Components

### `sdr/src/vtms_sdr/audio_capture.py`

Replaces `sdr.py` + `demod.py` for the monitoring path. Opens the K1 PRO as an ALSA capture device via `sounddevice` (PortAudio wrapper, already a project dependency for `AudioMonitor`).

Yields PCM audio blocks at 48kHz in a generator matching the existing `audio_stream()` consumer interface:

```python
def capture_stream(
    device: str | int,
    block_size: int = 2400,  # 50ms at 48kHz
    sample_rate: int = 48000,
) -> Generator[np.ndarray, None, None]:
    """Yield float32 mono audio blocks from ALSA capture device."""
```

Block size of 2400 samples (50ms) chosen to match the existing ~55ms block cadence without coupling to IQ decimation math.

**Squelch**: VOX-style energy detection on the captured audio. The radio's own squelch gates RF noise before the cable, but software squelch is still needed for recording/transcription gating (detecting transmission start/end). Uses RMS threshold with hold time, same parameters as existing `RecordConfig.squelch_db` and `squelch_hold_s`.

**Device detection**: auto-detect K1 PRO by USB vendor/product ID or ALSA device name substring. Fallback to manual `--alsa-device` specification.

### `sdr/src/vtms_sdr/alert_tx.py`

Handles outbound radio transmissions triggered by alerts.

```python
class AlertTransmitter:
    def __init__(
        self,
        device: str | int,
        cooldown_s: float = 60.0,
        max_duration_s: float = 10.0,
    ): ...

    def speak(self, text: str) -> bool:
        """Convert text to speech and transmit. Returns False if on cooldown."""

    def mute_capture(self) -> contextmanager:
        """Context manager that pauses RX capture during TX."""
```

**TTS engine**: `pyttsx3` for offline text-to-speech. No network dependency — critical at a race track with unreliable connectivity. Produces audio at 48kHz, played to the K1 PRO's ALSA playback device.

**Auto-PTT**: The K1 PRO cable detects outgoing audio and automatically keys the radio. The sensitivity dial on the cable is adjusted once during setup. No GPIO or serial PTT control needed.

**MQTT integration**: Subscribes to `lemons/alert/tx`. Payload is JSON: `{"text": "Low Oil Pressure", "alert_type": "oil_pressure"}`. The `alert_type` field is used for per-type cooldown tracking.

**TX safety**:
- Per-alert-type cooldown (default 60s, configurable)
- Hard max TX duration of 10s per transmission
- TX lock: pauses ALSA capture during playback to prevent feedback
- Web UI kill switch: MQTT control `set_tx_enabled` (true/false)
- TX disabled by default until explicitly enabled

### `sdr/src/vtms_sdr/session.py` (modified)

`RecordingSession` gains an `audio_source` mode:

```python
@dataclass
class RecordConfig:
    audio_source: str = "k1pro"  # "k1pro" or "sdr"
    alsa_device: str | None = None  # auto-detect if None
    # ... existing fields unchanged
```

When `audio_source="k1pro"`:
- `audio_stream()` calls `audio_capture.capture_stream()` instead of `sdr.stream()` + demod
- No IQ processing, no demodulation, no glitch repair
- Squelch uses audio-level VOX detection instead of IQ channel power
- Everything downstream (WebSocket, recorder, transcriber, squelch crossfade) is unchanged

When `audio_source="sdr"`:
- Existing RTL-SDR + demod pipeline (preserved for backward compatibility)

### CLI Changes

```
vtms-sdr record -f 435.625M --audio-source k1pro [--alsa-device hw:1,0]
vtms-sdr record -f 435.625M --audio-source sdr    # existing behavior
```

`--audio-source` defaults to `k1pro` when a K1 PRO device is detected, `sdr` otherwise.

## Modified Components

### `sdr/src/vtms_sdr/cli.py`

- Add `--audio-source` option (`k1pro` | `sdr`, default auto-detect)
- Add `--alsa-device` option (string, default auto-detect)
- Add `--tx-enabled` flag (default False)
- Add `--tx-cooldown` option (seconds, default 60)
- Wire `AlertTransmitter` when `--tx-enabled`

### Docker / Deploy

- Mount `/dev/snd` into vtms-sdr container for ALSA access
- Add `AUDIO_DEVICE` env var to docker-compose template
- K1 PRO USB device passthrough (already covered by existing `/dev/bus/usb` mount)
- Add `pyttsx3` and `espeak-ng` (TTS backend) to Dockerfile

### Web UI

- SDRPanel: add TX enable/disable toggle
- Alert rules: add `tx_enabled` boolean field to alert configuration
- No changes to SDRAudioPlayer, RecordingsPanel, TranscriptionLog, SignalMeter

## Retained Components (unchanged)

| Component | Role |
|-----------|------|
| `recorder.py` | Writes PCM blocks to WAV |
| `transcriber.py` | Whisper on squelch-gated audio |
| `audio_ws.py` | WebSocket broadcast (with sequence numbers) |
| `SDRAudioPlayer.tsx` | Browser playback |
| `session.py` squelch crossfade | Silence-fill and fade logic |
| `scanner.py` | RTL-SDR frequency sweep |
| `ScanDialog` / `ScanResults` | Web UI scan interface |
| `state.py` / `mqtt_bridge.py` | State management and MQTT |

## Retained for SDR-only Mode

| Component | Role |
|-----------|------|
| `sdr.py` | RTL-SDR device management (scanning + SDR fallback) |
| `demod.py` | FM/AM/SSB demodulation (scanning signal classification + SDR fallback) |
| `autotune.py` | Signal analysis for scan results |

## Removed from Recording Pipeline

The following code is no longer exercised in K1 PRO mode and can be simplified over time:
- IQ block processing in `audio_stream()` (demod, channel power, glitch repair)
- AGC gain ramping
- Tail-region spike suppressor
- Block-boundary crossfade logic (K1 PRO audio has no block artifacts)

## TX Safety Design

| Protection | Default | Configurable |
|-----------|---------|-------------|
| TX disabled at startup | Yes | `--tx-enabled` flag |
| Per-alert-type cooldown | 60s | `--tx-cooldown` |
| Max single TX duration | 10s | No (hard limit) |
| RX mute during TX | Always | No |
| Web UI kill switch | Available | MQTT `set_tx_enabled` |
| TX queue depth | 1 (drop if busy) | No |

## Configuration Example

Docker compose (base-pi):
```yaml
vtms-sdr:
  volumes:
    - /dev/bus/usb:/dev/bus/usb
    - /dev/snd:/dev/snd
    - /home/car/sdr-recordings:/app/recordings
  command: >-
    record
    --freq 435.625M
    --audio-source k1pro
    --mqtt-broker {{ mqtt_server }}
    --mqtt-prefix {{ mqtt_prefix }}
    --audio-ws-port 9003
    --transcribe
    --tx-enabled
    --tx-cooldown 60
```

## Testing Strategy

- Unit tests for `audio_capture.py` with mock `sounddevice` stream
- Unit tests for `alert_tx.py` with mock TTS and ALSA playback
- Integration test: `RecordingSession` with `audio_source="k1pro"` using a mock capture stream
- Existing tests for recorder, transcriber, WebSocket, and scan remain unchanged
- Manual test at the track: side-by-side comparison of K1 PRO recording vs RTL-SDR recording on the same transmission
