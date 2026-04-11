# SDR Web Control — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Wire end-to-end MQTT control of the SDR from the web UI — frequency, modulation, gain, squelch, PPM, and recording toggle — without restarting the session.

**Architecture:** Command queue pattern. MQTT control messages are enqueued by paho's thread; the streaming thread drains and applies them between audio blocks (~109ms). State feedback published back through existing MQTT bridge.

**Tech Stack:** Python (pytest, threading, queue), React/TypeScript (Vite), MQTT

**Design doc:** `docs/plans/2026-03-25-sdr-web-control.md`

---

### Task 1: SDRDevice.set_center_freq()

**Files:**
- Modify: `sdr/src/vtms_sdr/sdr.py:197-227` (add after `set_ppm`)
- Test: `sdr/tests/test_sdr.py`

**Step 1: Write the failing tests**

Add to `sdr/tests/test_sdr.py`:

```python
class TestSDRDeviceSetCenterFreq:
    """Test SDRDevice.set_center_freq() runtime retune."""

    def test_set_center_freq(self):
        """set_center_freq() sets frequency on the underlying device."""
        from vtms_sdr.sdr import SDRDevice
        sdr = SDRDevice(device_index=0)
        sdr._sdr = MagicMock()
        sdr.set_center_freq(462_562_500)
        assert sdr._sdr.center_freq == 462_562_500

    def test_set_center_freq_validates(self):
        """set_center_freq() rejects out-of-range frequencies."""
        from vtms_sdr.sdr import SDRDevice
        sdr = SDRDevice(device_index=0)
        sdr._sdr = MagicMock()
        with pytest.raises(ValueError, match="out of RTL-SDR range"):
            sdr.set_center_freq(1_000_000)

    def test_set_center_freq_raises_when_closed(self):
        """set_center_freq() raises RuntimeError if device not open."""
        from vtms_sdr.sdr import SDRDevice
        sdr = SDRDevice(device_index=0)
        sdr._sdr = None
        with pytest.raises(RuntimeError, match="not open"):
            sdr.set_center_freq(146_520_000)
```

**Step 2: Run tests to verify they fail**

Run: `cd sdr && python -m pytest tests/test_sdr.py::TestSDRDeviceSetCenterFreq -v`
Expected: FAIL — `AttributeError: 'SDRDevice' object has no attribute 'set_center_freq'`

**Step 3: Implement set_center_freq**

Add to `sdr/src/vtms_sdr/sdr.py` after `set_ppm()` (after line 226):

```python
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
```

**Step 4: Run tests to verify they pass**

Run: `cd sdr && python -m pytest tests/test_sdr.py::TestSDRDeviceSetCenterFreq -v`
Expected: 3 passed

**Step 5: Commit**

```bash
git add sdr/src/vtms_sdr/sdr.py sdr/tests/test_sdr.py
git commit -m "feat(sdr): add set_center_freq() for runtime retuning"
```

---

### Task 2: AudioRecorder pause/unpause/stop

**Files:**
- Modify: `sdr/src/vtms_sdr/recorder.py:32-82` (add _paused event, pause/unpause/stop/is_paused)
- Modify: `sdr/src/vtms_sdr/recorder.py:224` (gate writes on _paused)
- Test: `sdr/tests/test_recorder.py`

**Step 1: Write the failing tests**

Add to `sdr/tests/test_recorder.py`:

```python
class TestAudioRecorderPause:
    """Test pause/unpause/stop/is_paused API."""

    def test_pause_skips_writes(self, tmp_path):
        """Paused recorder should not write audio to file."""
        output = tmp_path / "test.wav"
        recorder = AudioRecorder(output, audio_format="wav", squelch_db=-100)
        recorder.pause()
        stats = recorder.record(make_audio_generator(num_blocks=5, block_size=4800))
        assert stats["samples_written"] == 0

    def test_unpause_resumes_writes(self, tmp_path):
        """Unpausing should allow writes again."""
        output = tmp_path / "test.wav"
        recorder = AudioRecorder(output, audio_format="wav", squelch_db=-100)
        recorder.pause()

        blocks_seen = 0
        def gen():
            nonlocal blocks_seen
            for item in make_audio_generator(num_blocks=6, block_size=4800):
                blocks_seen += 1
                if blocks_seen == 3:
                    recorder.unpause()
                yield item

        stats = recorder.record(gen())
        # First 2 blocks paused (0 written), block 3 unpauses, blocks 3-6 written
        assert stats["samples_written"] == 4 * 4800

    def test_is_paused_property(self, tmp_path):
        """is_paused reflects pause state."""
        recorder = AudioRecorder(tmp_path / "test.wav", squelch_db=-100)
        assert not recorder.is_paused
        recorder.pause()
        assert recorder.is_paused
        recorder.unpause()
        assert not recorder.is_paused

    def test_stop_method(self, tmp_path):
        """Public stop() should halt the recording loop."""
        output = tmp_path / "test.wav"
        recorder = AudioRecorder(output, audio_format="wav", squelch_db=-100)

        blocks_yielded = 0
        def gen():
            nonlocal blocks_yielded
            for item in make_audio_generator(num_blocks=100, block_size=4800):
                blocks_yielded += 1
                yield item
                if blocks_yielded >= 3:
                    recorder.stop()

        stats = recorder.record(gen())
        assert blocks_yielded <= 5

    def test_pause_does_not_stop_loop(self, tmp_path):
        """Paused recorder should still iterate through all blocks."""
        output = tmp_path / "test.wav"
        recorder = AudioRecorder(output, audio_format="wav", squelch_db=-100)
        recorder.pause()

        blocks_seen = 0
        def gen():
            nonlocal blocks_seen
            for item in make_audio_generator(num_blocks=5, block_size=4800):
                blocks_seen += 1
                yield item

        recorder.record(gen())
        assert blocks_seen == 5
```

**Step 2: Run tests to verify they fail**

Run: `cd sdr && python -m pytest tests/test_recorder.py::TestAudioRecorderPause -v`
Expected: FAIL — `AttributeError: 'AudioRecorder' object has no attribute 'pause'`

**Step 3: Implement pause/unpause/stop/is_paused**

In `sdr/src/vtms_sdr/recorder.py`:

1. In `__init__`, add after `self._stopped = threading.Event()` (line 74):
```python
self._paused = threading.Event()
```

2. Add methods after `__init__` (after line 82):
```python
def pause(self) -> None:
    """Pause recording. Audio blocks are skipped but the loop continues."""
    self._paused.set()

def unpause(self) -> None:
    """Resume recording after a pause."""
    self._paused.clear()

def stop(self) -> None:
    """Signal the recorder to stop after the current block."""
    self._stopped.set()

@property
def is_paused(self) -> bool:
    """Whether recording is currently paused."""
    return self._paused.is_set()
```

3. In `_record_wav`, change the write gate (line 224) from:
```python
if is_above:
```
to:
```python
if is_above and not self._paused.is_set():
```

Also gate the audio monitor and sample counting on the same condition. The squelch callback and transcription should still fire (they track signal state, not recording state).

**Step 4: Run tests to verify they pass**

Run: `cd sdr && python -m pytest tests/test_recorder.py::TestAudioRecorderPause -v`
Expected: 5 passed

**Step 5: Run full recorder test suite for regressions**

Run: `cd sdr && python -m pytest tests/test_recorder.py -v`
Expected: All existing tests pass

**Step 6: Commit**

```bash
git add sdr/src/vtms_sdr/recorder.py sdr/tests/test_recorder.py
git commit -m "feat(recorder): add pause/unpause/stop API for web control"
```

---

### Task 3: RecordingSession command queue wiring

**Files:**
- Modify: `sdr/src/vtms_sdr/session.py:64-128` (add command queue, control handler, drain loop, publish ppm/recording)
- Test: `sdr/tests/test_session_mqtt.py`

**Step 1: Write the failing tests**

Add to `sdr/tests/test_session_mqtt.py`:

```python
class TestSessionControlQueue:
    """Test command queue wiring for MQTT control in RecordingSession."""

    def _make_config(self, **overrides):
        from vtms_sdr.session import RecordConfig
        defaults = dict(
            freq=146_520_000,
            mod="fm",
            output_path=Path("test.wav"),
            audio_format="wav",
            gain="auto",
            squelch_db=-30.0,
            device=0,
            ppm=0,
        )
        defaults.update(overrides)
        return RecordConfig(**defaults)

    @patch("vtms_sdr.sdr.SDRDevice")
    @patch("vtms_sdr.demod.Demodulator")
    @patch("vtms_sdr.recorder.AudioRecorder")
    def test_registers_control_handler(self, MockRecorder, MockDemod, MockSDR):
        """run() should register a control handler on the StateManager."""
        from vtms_sdr.session import RecordingSession
        from vtms_sdr.state import StateManager

        mock_sdr = MagicMock()
        mock_sdr.sample_rate = 2_048_000
        mock_sdr.center_freq = 146_520_000
        mock_sdr.stream.return_value = iter([])
        MockSDR.return_value.__enter__ = MagicMock(return_value=mock_sdr)
        MockSDR.return_value.__exit__ = MagicMock(return_value=False)
        MockDemod.create.return_value = MagicMock()

        mock_recorder = MagicMock()
        mock_recorder.record.return_value = {"file": "t.wav", "audio_duration_sec": 0, "file_size_bytes": 0}
        MockRecorder.return_value = mock_recorder

        sm = StateManager()
        config = self._make_config(state_manager=sm)
        session = RecordingSession(config)
        session.run()

        # Should have at least one control handler registered
        assert len(sm._control_handlers) >= 1

    @patch("vtms_sdr.sdr.SDRDevice")
    @patch("vtms_sdr.demod.Demodulator")
    @patch("vtms_sdr.recorder.AudioRecorder")
    def test_set_freq_applies(self, MockRecorder, MockDemod, MockSDR):
        """set_freq control should call sdr.set_center_freq and update state."""
        from vtms_sdr.session import RecordingSession
        from vtms_sdr.state import StateManager

        iq_block = np.zeros(256, dtype=np.complex64)

        mock_sdr = MagicMock()
        mock_sdr.sample_rate = 2_048_000
        mock_sdr.center_freq = 146_520_000
        mock_sdr.stream.return_value = iter([iq_block, iq_block])
        MockSDR.return_value.__enter__ = MagicMock(return_value=mock_sdr)
        MockSDR.return_value.__exit__ = MagicMock(return_value=False)

        mock_demod = MagicMock()
        mock_demod.demodulate.return_value = np.zeros(128, dtype=np.float32)
        mock_demod.pre_hp_audio = None
        MockDemod.create.return_value = mock_demod

        sm = StateManager()

        # Inject control command after first block is consumed
        block_count = 0
        original_stream = mock_sdr.stream.return_value

        def recording_side_effect(gen, **kw):
            for item in gen:
                pass  # drain all
            return {"file": "t.wav", "audio_duration_sec": 0, "file_size_bytes": 0}

        mock_recorder = MagicMock()
        mock_recorder.record.side_effect = recording_side_effect
        MockRecorder.return_value = mock_recorder

        config = self._make_config(state_manager=sm)
        session = RecordingSession(config)

        # Dispatch a set_freq command before run — it will be picked up by drain
        # We need to dispatch after on_control is registered, so we hook into
        # the StateManager subscribe to know when session starts publishing
        freq_applied = []
        def on_state(key, value):
            if key == "status" and value == "recording":
                sm.dispatch_control("set_freq", "462562500")
            if key == "freq" and value == 462_562_500:
                freq_applied.append(True)

        sm.subscribe(on_state)

        session.run()

        # Verify the freq was applied
        assert len(freq_applied) > 0
        mock_sdr.set_center_freq.assert_called_with(462_562_500)

    @patch("vtms_sdr.sdr.SDRDevice")
    @patch("vtms_sdr.demod.Demodulator")
    @patch("vtms_sdr.recorder.AudioRecorder")
    def test_set_recording_pauses(self, MockRecorder, MockDemod, MockSDR):
        """set_recording=false should pause the recorder."""
        from vtms_sdr.session import RecordingSession
        from vtms_sdr.state import StateManager

        iq_block = np.zeros(256, dtype=np.complex64)

        mock_sdr = MagicMock()
        mock_sdr.sample_rate = 2_048_000
        mock_sdr.center_freq = 146_520_000
        mock_sdr.stream.return_value = iter([iq_block, iq_block])
        MockSDR.return_value.__enter__ = MagicMock(return_value=mock_sdr)
        MockSDR.return_value.__exit__ = MagicMock(return_value=False)

        mock_demod = MagicMock()
        mock_demod.demodulate.return_value = np.zeros(128, dtype=np.float32)
        mock_demod.pre_hp_audio = None
        MockDemod.create.return_value = mock_demod

        sm = StateManager()

        mock_recorder = MagicMock()
        mock_recorder.record.side_effect = lambda gen, **kw: (
            [_ for _ in gen],
            {"file": "t.wav", "audio_duration_sec": 0, "file_size_bytes": 0},
        )[1]
        MockRecorder.return_value = mock_recorder

        def on_state(key, value):
            if key == "status" and value == "recording":
                sm.dispatch_control("set_recording", "false")

        sm.subscribe(on_state)

        config = self._make_config(state_manager=sm)
        session = RecordingSession(config)
        session.run()

        mock_recorder.pause.assert_called()

    @patch("vtms_sdr.sdr.SDRDevice")
    @patch("vtms_sdr.demod.Demodulator")
    @patch("vtms_sdr.recorder.AudioRecorder")
    def test_publishes_ppm_and_recording(self, MockRecorder, MockDemod, MockSDR):
        """run() should publish ppm and recording in initial state."""
        from vtms_sdr.session import RecordingSession
        from vtms_sdr.state import StateManager

        mock_sdr = MagicMock()
        mock_sdr.sample_rate = 2_048_000
        mock_sdr.center_freq = 146_520_000
        mock_sdr.stream.return_value = iter([])
        MockSDR.return_value.__enter__ = MagicMock(return_value=mock_sdr)
        MockSDR.return_value.__exit__ = MagicMock(return_value=False)
        MockDemod.create.return_value = MagicMock()

        mock_recorder = MagicMock()
        mock_recorder.record.return_value = {"file": "t.wav", "audio_duration_sec": 0, "file_size_bytes": 0}
        MockRecorder.return_value = mock_recorder

        sm = StateManager()
        published = {}
        sm.subscribe(lambda k, v: published.update({k: v}))

        config = self._make_config(state_manager=sm, ppm=5)
        session = RecordingSession(config)
        session.run()

        assert published.get("ppm") == 5
        assert "recording" in published
```

**Step 2: Run tests to verify they fail**

Run: `cd sdr && python -m pytest tests/test_session_mqtt.py::TestSessionControlQueue -v`
Expected: FAIL — no control handler registered, set_center_freq not called, etc.

**Step 3: Implement command queue in session.py**

Modify `sdr/src/vtms_sdr/session.py`:

1. Add `import queue` to imports (top of file).

2. In `run()`, after publishing initial state and creating the demodulator, add command queue setup. The recorder reference needs to be available, so restructure `_run_headless` to accept a `cmd_queue` parameter. Alternatively, create the recorder inside `run()` before branching.

The cleanest approach: create a `_drain_commands` static/helper method and pass all mutable targets to it. Wire the control handler in `run()` before calling `_run_headless` or `_run_with_monitor`.

In `run()`, after line 91 (`demod_holder = [demod]`), add:

```python
import queue as _queue
cmd_queue = _queue.SimpleQueue()

if sm is not None:
    sm.on_control(lambda action, value: cmd_queue.put((action, value)))
```

3. Modify `audio_stream()` generator to drain commands each iteration.

4. Add initial state for `ppm` and `recording`:
```python
if sm is not None:
    sm.update("freq", cfg.freq)
    sm.update("mod", cfg.mod)
    sm.update("gain", cfg.gain)
    sm.update("squelch_db", cfg.squelch_db)
    sm.update("ppm", cfg.ppm)
    sm.update("recording", True)
    sm.update("status", "recording")
```

5. Add `_drain_commands` as a module-level function or session method. It needs access to: sdr, recorder, demod_holder, sm, cfg. Since recorder is created in `_run_headless`/`_run_with_monitor`, the drain must happen inside `audio_stream()` which has closure access to sdr, demod_holder, sm, cfg. The recorder reference can be passed via a mutable holder similar to demod_holder.

Implementation approach for `audio_stream()`:

```python
# Mutable holder so audio_stream can reference recorder set later
recorder_holder = [None]

def audio_stream():
    for iq_block in sdr.stream():
        # Drain pending control commands
        while True:
            try:
                action, value = cmd_queue.get_nowait()
            except _queue.Empty:
                break
            _apply_control(action, value, sdr, recorder_holder[0],
                           demod_holder, sm, cfg)

        iq_pwr = iq_power_db(iq_block)
        if sm is not None:
            sm.update("signal_power", float(iq_pwr))
        audio = demod_holder[0].demodulate(iq_block)
        if cfg.audio_ws is not None:
            cfg.audio_ws.broadcast(audio.tobytes())
        pre_hp = getattr(demod_holder[0], "pre_hp_audio", None)
        if pre_hp is not None:
            yield (iq_pwr, audio, pre_hp)
        else:
            yield (iq_pwr, audio)
```

6. Add `_apply_control` as a module-level helper:

```python
def _apply_control(action, value, sdr, recorder, demod_holder, sm, cfg):
    """Apply a single control command. Called from the streaming thread."""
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

        elif action == "set_ppm":
            ppm = int(value)
            sdr.set_ppm(ppm)
            cfg.ppm = ppm
            if sm:
                sm.update("ppm", ppm)

        elif action == "set_mod":
            from .demod import Demodulator
            mod = str(value).lower()
            demod_holder[0] = Demodulator.create(mod, sample_rate=sdr.sample_rate)
            cfg.mod = mod
            if sm:
                sm.update("mod", mod)

        elif action == "set_recording":
            recording = str(value).lower() in ("true", "1", "on")
            if recorder:
                if recording:
                    recorder.unpause()
                else:
                    recorder.pause()
            if sm:
                sm.update("recording", recording)

    except Exception:
        logger.warning("Failed to apply control %s=%r", action, value, exc_info=True)
```

**Step 4: Run tests to verify they pass**

Run: `cd sdr && python -m pytest tests/test_session_mqtt.py::TestSessionControlQueue -v`
Expected: 4 passed

**Step 5: Run full session test suite for regressions**

Run: `cd sdr && python -m pytest tests/test_session.py tests/test_session_mqtt.py -v`
Expected: All pass

**Step 6: Commit**

```bash
git add sdr/src/vtms_sdr/session.py sdr/tests/test_session_mqtt.py
git commit -m "feat(session): wire command queue for MQTT control actions"
```

---

### Task 4: Frontend types update

**Files:**
- Modify: `web/src/types/sdr.ts`

**Step 1: Update SDRControlAction**

In `web/src/types/sdr.ts`, add `"set_mod"` and `"set_recording"` to the union:

```typescript
export type SDRControlAction =
  | "set_freq"
  | "set_squelch"
  | "set_gain"
  | "set_ppm"
  | "set_mod"
  | "set_recording"
  | "set_config"
  | "autotune";
```

**Step 2: Add recording to SDRState**

```typescript
export interface SDRState {
  freq: number | null;
  mod: string | null;
  gain: number | string | null;
  squelch_db: number | null;
  status: SDRStatus;
  signal_power: number | null;
  ppm: number | null;
  recording: boolean;
}
```

**Step 3: Verify build**

Run: `cd web && npx tsc --noEmit`
Expected: Type errors in files that reference SDRState (useSDR.ts needs `recording` in initialState). This is expected and will be fixed in Task 5.

**Step 4: Commit**

```bash
git add web/src/types/sdr.ts
git commit -m "feat(web): add set_mod, set_recording types and recording state"
```

---

### Task 5: useSDR hook update

**Files:**
- Modify: `web/src/hooks/useSDR.ts`

**Step 1: Add recording to initialState**

Change `initialState`:

```typescript
const initialState: SDRState = {
  freq: null,
  mod: null,
  gain: null,
  squelch_db: null,
  status: "offline",
  signal_power: null,
  ppm: null,
  recording: false,
};
```

**Step 2: Add recording case to handleMessage switch**

After the `ppm` case (line 90), add:

```typescript
case "recording":
  setState((prev) => ({
    ...prev,
    recording: payload === "True" || payload === "true" || payload === "1",
  }));
  break;
```

Note: Python's `str(True)` produces `"True"` (capital T), so we need to handle both cases.

**Step 3: Verify build**

Run: `cd web && npx tsc --noEmit`
Expected: PASS (or errors only in SDRControls which Task 6 addresses — the `recording` prop isn't consumed there yet, so no error expected).

**Step 4: Commit**

```bash
git add web/src/hooks/useSDR.ts
git commit -m "feat(web): handle recording state in useSDR hook"
```

---

### Task 6: SDRControls — frequency input, modulation selector, recording toggle

**Files:**
- Modify: `web/src/components/SDRControls.tsx`

**Step 1: Add recording prop to interface**

Add `recording: boolean;` to `SDRControlsProps`.

**Step 2: Replace frequency display with editable input**

Replace the static frequency display with a text input + Set button. Use local state for the input value, initialize from the `freq` prop. On submit (Enter or click), parse as MHz, convert to Hz, and publish `set_freq`.

**Step 3: Add modulation dropdown**

Add a `<select>` element with FM/AM options. On change, publish `set_mod` with lowercase value. Current value driven by the `mod` prop.

**Step 4: Add recording toggle button**

Add a button that shows "Recording" or "Paused" based on the `recording` prop. On click, publish `set_recording` with the opposite boolean value.

**Step 5: Implementation**

```tsx
import { useCallback, useState, useEffect } from "react";
import type { SDRControlAction } from "../types/sdr";

interface SDRControlsProps {
  freq: number | null;
  mod: string | null;
  squelchDb: number | null;
  gain: number | string | null;
  ppm: number | null;
  isActive: boolean;
  recording: boolean;
  onPublish: (action: SDRControlAction, value: string | number | Record<string, unknown>) => void;
}

function formatFrequency(hz: number): string {
  if (hz >= 1_000_000) {
    return `${(hz / 1_000_000).toFixed(3)} MHz`;
  }
  if (hz >= 1_000) {
    return `${(hz / 1_000).toFixed(1)} kHz`;
  }
  return `${hz} Hz`;
}

function freqToMhz(hz: number): string {
  return (hz / 1_000_000).toFixed(4);
}

export function SDRControls({
  freq,
  mod,
  squelchDb,
  gain,
  ppm,
  isActive,
  recording,
  onPublish,
}: SDRControlsProps) {
  const [freqInput, setFreqInput] = useState(freq != null ? freqToMhz(freq) : "");

  // Sync input when backend freq changes
  useEffect(() => {
    if (freq != null) {
      setFreqInput(freqToMhz(freq));
    }
  }, [freq]);

  const handleFreqSubmit = useCallback(() => {
    const mhz = parseFloat(freqInput);
    if (!isNaN(mhz) && mhz > 0) {
      onPublish("set_freq", Math.round(mhz * 1_000_000));
    }
  }, [freqInput, onPublish]);

  const handleFreqKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter") handleFreqSubmit();
    },
    [handleFreqSubmit],
  );

  const handleModChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      onPublish("set_mod", e.target.value);
    },
    [onPublish],
  );

  const handleRecordingToggle = useCallback(() => {
    onPublish("set_recording", recording ? "false" : "true");
  }, [recording, onPublish]);

  // ... existing slider handlers unchanged ...

  const handleSquelchChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      onPublish("set_squelch", parseFloat(e.target.value));
    },
    [onPublish],
  );

  const handleGainChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      onPublish("set_gain", parseFloat(e.target.value));
    },
    [onPublish],
  );

  const handlePpmChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      onPublish("set_ppm", parseInt(e.target.value, 10));
    },
    [onPublish],
  );

  const handleAutotune = useCallback(() => {
    onPublish("autotune", "");
  }, [onPublish]);

  const numericGain = typeof gain === "number" ? gain : 0;

  return (
    <div className="sdr-controls">
      {/* Frequency input */}
      <div className="sdr-controls__freq">
        <input
          type="text"
          className="sdr-controls__freq-input"
          value={freqInput}
          onChange={(e) => setFreqInput(e.target.value)}
          onKeyDown={handleFreqKeyDown}
          disabled={!isActive}
          placeholder="462.5625"
        />
        <span className="sdr-controls__freq-unit">MHz</span>
        <button
          className="sdr-controls__freq-set"
          onClick={handleFreqSubmit}
          disabled={!isActive}
        >
          Set
        </button>
      </div>

      {/* Modulation + Recording row */}
      <div className="sdr-controls__row">
        <label className="sdr-controls__mod-select">
          <span>Mod</span>
          <select
            value={mod ?? "fm"}
            onChange={handleModChange}
            disabled={!isActive}
          >
            <option value="fm">FM</option>
            <option value="am">AM</option>
          </select>
        </label>

        <button
          className={`sdr-controls__record-toggle ${recording ? "sdr-controls__record-toggle--active" : ""}`}
          onClick={handleRecordingToggle}
          disabled={!isActive}
        >
          {recording ? "● Recording" : "○ Paused"}
        </button>
      </div>

      {/* Existing sliders */}
      <div className="sdr-controls__sliders">
        {/* ... squelch, gain, ppm sliders unchanged ... */}
      </div>

      <button
        className="sdr-controls__autotune"
        onClick={handleAutotune}
        disabled={!isActive}
        title="Auto-tune gain, squelch, and modulation"
      >
        Autotune
      </button>
    </div>
  );
}
```

**Step 6: Verify build**

Run: `cd web && npx tsc --noEmit`
Expected: May have errors in SDRPanel.tsx (needs to pass `recording` prop). Fix in Task 7.

**Step 7: Commit**

```bash
git add web/src/components/SDRControls.tsx
git commit -m "feat(web): add frequency input, modulation selector, recording toggle"
```

---

### Task 7: SDRPanel — pass recording prop

**Files:**
- Modify: `web/src/components/SDRPanel.tsx`

**Step 1: Pass recording prop to SDRControls**

In `SDRPanel.tsx`, add `recording` to the SDRControls invocation:

```tsx
<SDRControls
  freq={state.freq}
  mod={state.mod}
  squelchDb={state.squelch_db}
  gain={state.gain}
  ppm={state.ppm}
  isActive={isActive}
  recording={state.recording}
  onPublish={onPublish}
/>
```

**Step 2: Verify full build**

Run: `cd web && npx tsc --noEmit && npx vite build`
Expected: PASS — clean build with no type errors.

**Step 3: Commit**

```bash
git add web/src/components/SDRPanel.tsx
git commit -m "feat(web): pass recording state to SDRControls"
```

---

### Task 8: Full integration test — run all backend tests

**Files:** None (verification only)

**Step 1: Run full SDR test suite**

Run: `cd sdr && python -m pytest tests/ -v`
Expected: All tests pass.

**Step 2: Run web build**

Run: `cd web && npx vite build`
Expected: Clean build.

**Step 3: Final commit if any fixups needed**

If any tests broke, fix and commit with appropriate message.

---

### Task 9: Build and push updated images

**Files:** None (deployment)

**Step 1: Build sdr image**

Run the existing build process for the arm64 sdr image and push to the LAN registry at `192.168.50.46:5000`.

**Step 2: Build web image**

Run the existing build process for the web image and push to the LAN registry.

**Step 3: Verify images in registry**

```bash
skopeo inspect docker://192.168.50.46:5000/vtms-sdr:latest | jq .Created
skopeo inspect docker://192.168.50.46:5000/vtms-web:latest | jq .Created
```

---

### Task 10: Deploy to base-pi

**Step 1: Pull and restart on Pi**

```bash
ssh -f car@100.86.19.96 'bash -c "cd /opt/vtms && docker compose pull && docker compose up -d > /tmp/vtms-deploy.log 2>&1 && echo DONE >> /tmp/vtms-deploy.log &"'
```

**Step 2: Verify deployment**

After pull completes, check:
```bash
ssh car@100.86.19.96 "docker ps; docker logs vtms-sdr --tail 10; docker logs vtms-web --tail 10"
```

**Step 3: Test from browser**

Open the web UI and verify:
- Frequency input shows current freq, can be changed
- Modulation dropdown works
- Recording toggle works
- Sliders (squelch, gain, PPM) still work
- Signal meter still updates
- Audio player still works
