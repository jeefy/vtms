# SDR Web Control — Design

**Date:** 2026-03-25
**Status:** Approved

## Goal

Full web UI control of the SDR server: live frequency tuning, modulation switching, gain/squelch/PPM adjustment, and recording start/stop — all without restarting the SDR session.

## Requirements

- **Live retune**: Change frequency on-the-fly (no session restart).
- **Single frequency at a time**: No scanning/cycling.
- **Record toggle**: Pause/resume WAV file writing. Squelch still gates when recording is active.
- **Full tuning panel**: Frequency, modulation (FM/AM), gain, squelch, PPM — all adjustable from the web UI.
- **State feedback**: Every applied change is confirmed back to the UI via MQTT state topics.

## Architecture

Completes the existing MQTT control loop. No new protocols, services, or ports.

```
Web UI (browser)
  │
  │ publish: {prefix}sdr/control/{action}  (MQTT)
  ▼
MQTT Broker
  │
  │ subscribe: {prefix}sdr/control/#
  ▼
MqttBridge._on_message()           ← existing, no changes
  │
  │ dispatch_control(action, value)
  ▼
StateManager                       ← existing, no changes
  │
  │ on_control callback            ← NEW: registered by RecordingSession
  ▼
Command Queue (queue.SimpleQueue)  ← NEW
  │
  │ drained each audio block in audio_stream() generator
  ▼
SDRDevice / AudioRecorder / Demodulator  (applied on streaming thread)
  │
  │ sm.update(key, new_value)      (confirms applied value)
  ▼
StateManager → MqttBridge → MQTT → Web UI  (existing path)
```

**Key constraint:** Only the streaming thread touches SDR hardware. MQTT callbacks (paho's network thread) enqueue commands into a `queue.SimpleQueue`. The streaming loop drains the queue between audio blocks (~109ms cadence).

## Control Actions

| Action | Payload | Effect |
|--------|---------|--------|
| `set_freq` | Hz as number/string | `sdr.set_center_freq(hz)`, update demod if sample rate changes |
| `set_gain` | dB number or `"auto"` | `sdr.set_gain(value)` |
| `set_squelch` | dB number | `recorder.squelch_db = value` |
| `set_ppm` | integer | `sdr.set_ppm(value)` |
| `set_mod` | `"fm"` or `"am"` | Swap `demod_holder[0]` with new `Demodulator.create()` |
| `set_recording` | `"true"` / `"false"` | `recorder.unpause()` / `recorder.pause()` |
| `autotune` | `""` | Existing autotune logic (unchanged) |

All actions publish confirmed state back via `sm.update()` after applying.

## State Keys Published

| Key | Type | Notes |
|-----|------|-------|
| `freq` | int (Hz) | Existing |
| `mod` | string | Existing |
| `gain` | float or `"auto"` | Existing |
| `squelch_db` | float | Existing |
| `status` | string | Existing |
| `signal_power` | float | Existing (debounced 5Hz) |
| `ppm` | int | NEW — was expected by web but never published |
| `recording` | bool | NEW — whether WAV writing is active |

## Backend Changes

### 1. SDRDevice — `sdr.py`

Add `set_center_freq(freq_hz: int)` method, following the pattern of `set_gain()` / `set_ppm()`:

- Validates frequency via existing `validate_frequency()`
- Sets `self._sdr.center_freq = freq_hz`
- Safe to call during streaming (same thread via command queue)

### 2. AudioRecorder — `recorder.py`

Add pause/unpause mechanism using a separate `_paused` threading.Event:

- `pause()` — sets `_paused`, skips WAV writes but loop continues
- `unpause()` — clears `_paused`, resumes writing
- `is_paused` property for state queries
- Recording loop continues iterating when paused (signal meter stays live, audio WS keeps streaming)
- Distinct from `_stopped` which breaks the loop entirely

In `_record_wav`, the write path becomes:

```python
if is_above and not self._paused.is_set():
    wav_file.write(audio_block)
```

Also add public `stop()` method exposing `_stopped.set()` for clean API.

### 3. RecordingSession — `session.py`

Wire the control loop:

1. Create `queue.SimpleQueue` for commands
2. Register `sm.on_control(lambda action, value: cmd_queue.put((action, value)))`
3. Add `_drain_commands()` that processes the queue — routes each action to the appropriate object (SDRDevice, recorder, demod_holder) and publishes confirmed state
4. Call `_drain_commands()` at the top of `audio_stream()`'s for-loop
5. Publish `ppm` and `recording` in initial state block

The command drain function handles all 6 action types (set_freq, set_gain, set_squelch, set_ppm, set_mod, set_recording). Each action: parse value, apply to target object, update config, publish confirmed state.

### 4. No changes needed

- **MqttBridge** — already receives control topics and dispatches to StateManager
- **StateManager** — already has `on_control()` / `dispatch_control()` API
- **Demodulator** — `Demodulator.create()` already supports runtime instantiation

## Frontend Changes

### 5. Types — `sdr.ts`

- Add `"set_mod"` and `"set_recording"` to `SDRControlAction` union
- Add `recording: boolean` to `SDRState`

### 6. Hook — `useSDR.ts`

- Handle `recording` state key in the message switch
- Initialize `recording: false` in `initialState`

### 7. Controls — `SDRControls.tsx`

Three new UI elements added to the existing component:

**Frequency input:** Text field showing MHz, user edits and presses Enter or clicks Set. Converts to Hz and publishes `set_freq`. Replaces the display-only frequency span.

**Modulation selector:** Dropdown with FM/AM options. Publishes `set_mod` with lowercase value.

**Recording toggle:** Button reflecting backend `recording` state. Publishes `set_recording` with `true`/`false`.

All controls disabled when `!isActive` (SDR offline), matching existing slider behavior.

### 8. Panel — `SDRPanel.tsx`

Pass `recording` state down to SDRControls.

## Files Modified

| File | Change |
|------|--------|
| `sdr/src/vtms_sdr/sdr.py` | Add `set_center_freq()` |
| `sdr/src/vtms_sdr/recorder.py` | Add `pause()`, `unpause()`, `is_paused`, `stop()` |
| `sdr/src/vtms_sdr/session.py` | Command queue, control handler wiring, drain loop |
| `web/src/types/sdr.ts` | Add `set_mod`, `set_recording` actions; `recording` state |
| `web/src/hooks/useSDR.ts` | Handle `recording` state key |
| `web/src/components/SDRControls.tsx` | Frequency input, modulation dropdown, record toggle |
| `web/src/components/SDRPanel.tsx` | Pass `recording` prop |

**No new files. No new dependencies. No config/deployment changes.**

## Testing

**Backend:**
- `SDRDevice.set_center_freq()` — mock pyrtlsdr, verify freq set
- `AudioRecorder` pause/unpause — verify blocks skipped/written correctly
- Command queue integration — MQTT message → StateManager → queue → applied → state feedback
- Error handling in drain (bad frequency, invalid gain value, etc.)

**Frontend:**
- Frequency input: MHz parsing, Hz conversion, Enter-to-submit
- Recording toggle: reflects backend state, publishes correct payload
- Modulation selector: publishes lowercase value
- Controls disabled when SDR offline
