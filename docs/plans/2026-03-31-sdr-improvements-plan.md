# SDR Subproject — Usability & Performance Improvement Plan

**Goal:** Address usability gaps, performance bottlenecks, and CLI↔Web parity issues in the `sdr/` subproject. Every UI/UX recommendation has a corresponding web dashboard action item.

**Scope:** `sdr/src/vtms_sdr/` (19 modules), `web/src/components/SDR*.tsx`, `web/src/hooks/useSDR.ts`, `web/src/styles/live.css`

**Priority legend:** P0 = bug/correctness, P1 = high-impact usability or performance, P2 = quality-of-life, P3 = nice-to-have

---

## Executive Summary

The SDR codebase is well-structured with solid fundamentals: layered error handling, graceful degradation for optional dependencies, USB error recovery with exponential backoff, and a clean pub/sub state bus. The web dashboard already has moderately complete SDR integration (signal meter, controls, transcription log, audio player) over MQTT.

The main improvement areas are:

1. **Performance** — Pure-Python Goertzel in `dcs.py`, missing FFT windowing in scanner, blocking WAV I/O in the audio loop
2. **TUI usability** — No transcription scroll, no terminal size guard, squelch/gain changes don't propagate to MQTT, no auto-tune progress feedback
3. **CLI usability** — Scan commands lack ETA, `--format mp3` documented but unimplemented, error messages missing context
4. **Web parity** — No scanning UI, no SSB modulation, no preset management, no keyboard shortcuts
5. **Documentation** — README lists 9 modules (actually 18+), DCS presets undocumented

---

## Part 1: Performance

### Task 1.1 — Vectorize Goertzel in `dcs.py` (P1)

**Problem:** `dcs.py:280` — `_goertzel_mag()` uses a pure Python `for` loop over every sample. This is the DCS decoder hot path, called on every audio block when DCS is enabled.

**Files:** `sdr/src/vtms_sdr/dcs.py`

**Fix:** Replace the for-loop with a NumPy vectorized implementation or use `scipy.signal` for tone detection. The Goertzel algorithm maps naturally to cumulative operations.

```python
# Before (pure Python, ~50x slower than numpy)
def _goertzel_mag(samples, freq, sample_rate):
    N = len(samples)
    k = int(0.5 + N * freq / sample_rate)
    w = 2.0 * math.pi * k / N
    coeff = 2.0 * math.cos(w)
    s0 = s1 = s2 = 0.0
    for x in samples:          # <-- hot loop
        s0 = x + coeff * s1 - s2
        s2 = s1
        s1 = s0
    return math.sqrt(s1*s1 + s2*s2 - coeff*s1*s2) / N

# After (numpy vectorized)
def _goertzel_mag(samples, freq, sample_rate):
    N = len(samples)
    k = round(N * freq / sample_rate)
    w = 2.0 * np.pi * k / N
    coeff = 2.0 * np.cos(w)
    # Process in one pass using numpy reduce or lfilter
    # Option A: scipy.signal.lfilter with IIR coefficients
    b = np.array([1.0])
    a = np.array([1.0, -coeff, 1.0])
    s = lfilter(b, a, samples)
    return np.sqrt(s[-1]**2 + s[-2]**2 - coeff * s[-1] * s[-2]) / N
```

**Validation:** Run `make sdr-test` — existing DCS tests must pass. Benchmark before/after on a 48 kHz block (1024 samples).

---

### Task 1.2 — Add FFT windowing to scanner power measurement (P1)

**Problem:** `scanner.py:177-206` — `_measure_power()` applies FFT directly to raw IQ samples without a window function. This causes spectral leakage, making adjacent-channel power measurements inaccurate and potentially missing weak signals near strong ones.

**Files:** `sdr/src/vtms_sdr/scanner.py`

**Fix:** Apply a Hann (or Blackman-Harris) window before FFT. Compensate for window loss in the power calculation.

```python
# In _measure_power(), before fft:
window = np.hanning(len(iq))
iq_windowed = iq * window
fft_result = np.fft.fft(iq_windowed)
# Compensate: divide power by mean(window^2)
compensation = np.mean(window ** 2)
power_spectrum = np.abs(fft_result) ** 2 / compensation
```

**Validation:** Run `make sdr-test`. Manual validation: scan a known FM broadcast band and compare signal levels with/without windowing.

---

### Task 1.3 — Non-blocking WAV write in recorder (P2)

**Problem:** `recorder.py:167-194` — `record()` calls `soundfile.write()` synchronously in the audio loop. If the filesystem stalls (SD card on Pi, NFS, etc.), audio blocks are dropped because the demodulator generator has no backpressure.

**Files:** `sdr/src/vtms_sdr/recorder.py`

**Fix:** Move WAV writing to a dedicated writer thread with a bounded queue. The recording loop enqueues audio blocks; the writer thread drains and writes. If the queue fills, log a warning (don't silently drop).

**Sketch:**
```python
import threading
import queue

class Recorder:
    def __init__(self, ...):
        self._write_queue: queue.Queue = queue.Queue(maxsize=200)
        self._writer_thread: threading.Thread | None = None

    def _writer_loop(self):
        while True:
            block = self._write_queue.get()
            if block is None:  # sentinel
                break
            self._sf.write(block)

    def record(self, audio_gen):
        self._writer_thread = threading.Thread(target=self._writer_loop, daemon=True)
        self._writer_thread.start()
        for iq_pwr, audio in audio_gen:
            # ... squelch logic ...
            try:
                self._write_queue.put_nowait(audio)
            except queue.Full:
                logger.warning("Write queue full — audio block dropped")
```

**Validation:** Run `make sdr-test`. Stress test: record while inducing I/O pressure (`sync; echo 3 > /proc/sys/vm/drop_caches` on test Pi).

---

### Task 1.4 — Scanner early-exit and parallel dwell (P3)

**Problem:** `scanner.py:259, 366, 475` — Each frequency requires two full read cycles (one discarded for PLL settling) and a complete FFT, even when the goal is just threshold detection. Clear scan iterates all channels every pass without skipping already-decided ones.

**Files:** `sdr/src/vtms_sdr/scanner.py`

**Fix (incremental):**
1. Skip PLL settling read if frequency delta < 100 kHz (PLL already locked)
2. In clear scan, skip channels already in `ever_active` set
3. (Optional, P3) Use a thread pool to measure multiple frequencies concurrently on systems with multiple RTL-SDR dongles

**Validation:** Run `make sdr-test`. Measure wall-clock time for `scan active 144-148 --step 25k` before/after.

---

## Part 2: TUI Usability (monitor.py)

### Task 2.1 — Terminal size guard (P1)

**Problem:** `monitor.py` doesn't check terminal dimensions. If the terminal is narrower than ~65 columns or shorter than ~20 rows, the footer truncates, the signal bar wraps, and curses may throw exceptions silently caught at lines 561/571.

**Files:** `sdr/src/vtms_sdr/monitor.py`

**Fix:** On startup (inside the curses wrapper), check `curses.LINES` and `curses.COLS`. If below minimum (80×24), display a clear message and exit:
```
Terminal too small (current: 60×18, minimum: 80×24).
Resize your terminal and try again.
```

**Web parity:** The web dashboard uses responsive flexbox and has no minimum size issue. No web change needed, but consider adding a `min-width` CSS guard on `.sdr-panel` to prevent controls from collapsing on very narrow viewports (< 320px).

- **Web file:** `web/src/styles/live.css` — add `.sdr-panel { min-width: 320px; }`

---

### Task 2.2 — Transcription log scrollback (P1)

**Problem:** `monitor.py:156, 234-236` — The transcription log shows only the last 100 lines with no scroll control. During long monitoring sessions, earlier transcriptions are lost.

**Files:** `sdr/src/vtms_sdr/monitor.py`

**Fix:** Replace the static line rendering with a `curses.pad` for the transcription area. Add `PgUp`/`PgDn` (or `j`/`k`) keys to scroll through history. Increase the buffer to 1000 lines. Show a scroll indicator (e.g., `↑ 42 more` / `↓ end`) at the top/bottom of the transcription area.

**Key binding additions:**
- `PgUp` / `k` — Scroll transcription up
- `PgDn` / `j` — Scroll transcription down
- `Home` — Jump to oldest
- `End` — Jump to newest (auto-scroll resumes)

**Web parity:** `TranscriptionLog.tsx` already has auto-scroll and a 200-line buffer. Match improvements:

- **Web file:** `web/src/components/TranscriptionLog.tsx`
  - Increase buffer from 200 to 1000 lines
  - Add a "scroll to bottom" FAB button when the user scrolls up (already have `autoScroll` ref logic — extend it)
  - Show line count indicator (e.g., "Showing 200 of 847 transcriptions")

- **Web file:** `web/src/styles/live.css`
  - Style the scroll-to-bottom button and line count indicator

---

### Task 2.3 — Propagate TUI control changes to MQTT (P0 — correctness)

**Problem:** `monitor.py:287-292, 296-306` — When the user adjusts squelch, gain, or PPM via keyboard, the changes are applied locally to the `Recorder` and `SDRDevice` objects but **not** published to the `StateManager`. This means:
- The web dashboard shows stale values
- MQTT subscribers (including any logging) don't see the changes
- If the web UI sends a control command, it overwrites the TUI user's adjustment

**Files:** `sdr/src/vtms_sdr/monitor.py`, `sdr/src/vtms_sdr/session.py`

**Fix:** After each keyboard-driven change, publish the new value through the state manager:
```python
# In _handle_input(), after squelch change:
self._recorder.squelch_db = new_squelch
self._state.set("squelch_db", new_squelch)  # <-- ADD THIS

# After gain change:
self._sdr.set_gain(new_gain)
self._state.set("gain", new_gain)  # <-- ADD THIS

# After PPM change:
self._sdr.set_ppm(new_ppm)
self._state.set("ppm", new_ppm)  # <-- ADD THIS
```

**Web parity:** No web change needed — the web already reads from MQTT state topics. This fix makes the web dashboard reflect TUI changes in real time.

**Validation:** Start a recording session with monitor + MQTT bridge. Adjust gain in the TUI. Verify `mosquitto_sub -t 'vtms/sdr/state/gain'` receives the update. Verify the web dashboard slider moves.

---

### Task 2.4 — Auto-tune progress feedback (P2)

**Problem:** `monitor.py:318` — Pressing `a` sets a flag, but the auto-tune analysis happens asynchronously in the session audio loop (`session.py:395-430`). There's no immediate feedback that the request was received, and the result appears as a 5-second status message that's easy to miss.

**Files:** `sdr/src/vtms_sdr/monitor.py`, `sdr/src/vtms_sdr/session.py`

**Fix:**
1. On `a` keypress, immediately show `"Auto-tune: analyzing..."` in the status area (yellow, pulsing if terminal supports it)
2. When the session completes auto-tune, publish the result through state manager with a structured payload: `{ status: "complete", mod: "FM", gain: 30, squelch: -45, confidence: 0.82 }`
3. Monitor displays the result for 8 seconds (up from 5) with confidence percentage

**Web parity:** The web dashboard's autotune button already has a pulse animation (`pulse-amber` keyframe in `live.css`). Match improvements:

- **Web file:** `web/src/components/SDRControls.tsx`
  - Show confidence percentage next to the auto-tune result
  - Keep the result visible for 8 seconds (match TUI)
  - Show "Analyzing..." immediately on button press

---

### Task 2.5 — Monitor audio queue drop notification (P2)

**Problem:** `monitor.py:69-71` — When the audio queue is full (MAX_QUEUE_SIZE=50), blocks are silently dropped with `queue.Full` caught and ignored. The user has no idea audio is being lost.

**Files:** `sdr/src/vtms_sdr/monitor.py`

**Fix:** Track drop count. Show a transient warning in the status area when drops occur: `"⚠ Audio: 3 blocks dropped (UI too slow)"`. Reset counter when queue drains below 50%.

**Web parity:** `SDRAudioPlayer.tsx` uses Web Audio API buffering which handles this differently, but should show a similar indicator:

- **Web file:** `web/src/components/SDRAudioPlayer.tsx`
  - Track WebSocket message gaps (timestamp discontinuities)
  - Show a brief "Audio gap detected" indicator near the audio controls

---

## Part 3: CLI Usability

### Task 3.1 — Scan progress with ETA (P1)

**Problem:** `scanner.py:273-277, 350-356, 460-465` — `scan active` shows percentage but no ETA. `scan clear` and `scan recommend` show no percentage at all.

**Files:** `sdr/src/vtms_sdr/scanner.py`

**Fix:** Add a progress tracker class that all three scan modes use:
```python
class ScanProgress:
    def __init__(self, total_steps: int, label: str):
        self._start = time.monotonic()
        self._total = total_steps
        self._current = 0

    def update(self, current: int):
        self._current = current
        elapsed = time.monotonic() - self._start
        rate = current / elapsed if elapsed > 0 else 0
        remaining = (self._total - current) / rate if rate > 0 else 0
        pct = current / self._total * 100
        print(f"\r{self._label}: {pct:.0f}% ({current}/{self._total}) "
              f"ETA: {remaining:.0f}s", end="", file=sys.stderr)
```

Apply to all three scan commands: `scan_active()`, `scan_clear()`, `scan_recommend()`.

**Web parity:** When scanning is exposed in the web UI (see Part 4), use a progress bar component with ETA.

---

### Task 3.2 — Remove or implement `--format mp3` (P0 — documentation correctness)

**Problem:** The README documents `--format mp3` but `recorder.py:82` and `cli.py:92` only support `wav`. Users who try `--format mp3` get no error — it's simply not a valid Click choice.

**Files:** `sdr/README.md`, `sdr/src/vtms_sdr/cli.py`, `sdr/src/vtms_sdr/recorder.py`

**Fix (choose one):**
- **Option A (recommended):** Remove `--format mp3` from README. WAV is lossless and appropriate for radio transcription. Add a note: "Convert to MP3 post-recording with `ffmpeg -i output.wav output.mp3`."
- **Option B:** Implement MP3 output using `pydub` or `lameenc` as an optional dependency (`extras_require = { "mp3": ["pydub"] }`).

**Web parity:** N/A — web streams live audio, doesn't record to file.

---

### Task 3.3 — Improve frequency validation error messages (P2)

**Problem:** `cli.py:327-332` — Parse errors are caught but the message doesn't echo back what the user typed. `utils.py:85-89` range check is better but still terse.

**Files:** `sdr/src/vtms_sdr/cli.py`, `sdr/src/vtms_sdr/utils.py`

**Fix:**
```python
# Before:
except ValueError:
    click.echo("Invalid frequency format", err=True)

# After:
except ValueError:
    click.echo(f"Invalid frequency: '{freq_str}'. Expected formats: 146.52M, 462.5625MHz, 146520000", err=True)
```

**Web parity:** `SDRControls.tsx` frequency input should show inline validation:

- **Web file:** `web/src/components/SDRControls.tsx`
  - Add input validation on the frequency field (24 MHz – 1.766 GHz range check)
  - Show red border + helper text for invalid frequencies

- **Web file:** `web/src/styles/live.css`
  - Style `.sdr-controls__freq-input--invalid` with red border and error text

---

## Part 4: Web Parity — Missing Features

### Task 4.1 — Add SSB modulation option (P1)

**Problem:** `SDRControls.tsx` modulation dropdown only offers FM and AM. The SDR backend supports SSB (single-sideband), which is used for amateur radio voice communications.

**Files:**
- `web/src/components/SDRControls.tsx` — Add "SSB" to modulation options
- `web/src/types/sdr.ts` — Add `"ssb"` to modulation type union

**Fix:** Straightforward — add the option to the dropdown. The MQTT control path already handles arbitrary modulation strings.

---

### Task 4.2 — Add keyboard shortcuts to web dashboard (P2)

**Problem:** The TUI has comprehensive keyboard shortcuts (`+/-` volume, `s/S` squelch, `g/G` gain, `p/P` PPM, `a` autotune, `q` quit). The web dashboard requires mouse interaction for everything.

**Files:**
- `web/src/components/SDRPanel.tsx` — Add `useEffect` with `keydown` listener
- `web/src/components/SDRControls.tsx` — Accept keyboard-driven value changes

**Key mapping (match TUI):**
| Key | Action |
|-----|--------|
| `+` / `=` | Volume up 5% |
| `-` | Volume down 5% |
| `s` | Squelch down 1 dB |
| `S` (Shift+s) | Squelch up 1 dB |
| `g` | Gain down 1 dB |
| `G` (Shift+g) | Gain up 1 dB |
| `p` | PPM down 1 |
| `P` (Shift+p) | PPM up 1 |
| `a` | Trigger auto-tune |
| `Space` | Toggle recording |

**Important:** Only capture keys when no input field is focused (`document.activeElement.tagName !== 'INPUT'`).

**Show a keyboard shortcut hint** in the SDR panel footer (toggleable with `?` key).

---

### Task 4.3 — Add preset selector to web dashboard (P2)

**Problem:** The CLI has a full preset system (`--preset`, YAML-based frequency profiles with modulation, gain, squelch, DCS code). The web dashboard has no preset support — users must manually enter frequency + settings every time.

**Files:**
- Create: `web/src/components/PresetSelector.tsx` — Dropdown/modal for preset selection
- Modify: `web/src/components/SDRControls.tsx` — Integrate preset selector
- Modify: `web/src/hooks/useSDR.ts` — Add preset loading (fetch from server API or embed in config)
- Modify: `web/src/types/sdr.ts` — Add `Preset` type
- Modify: `server/src/config-store.ts` — Serve presets from YAML via API endpoint
- Style: `web/src/styles/live.css` — Preset selector styles

**Approach:** Load presets from the server (which reads `sdr/presets.yaml`). Display as a dropdown above the frequency input. Selecting a preset populates all fields and sends the corresponding MQTT control commands.

---

### Task 4.4 — Scanning UI in web dashboard (P3)

**Problem:** The CLI's `scan active`, `scan clear`, and `scan recommend` commands have no web equivalent. Scanning is a key discovery feature for finding active frequencies.

**Files:**
- Create: `web/src/components/ScanDialog.tsx` — Modal with scan parameters (start/end freq, step, threshold, mode)
- Create: `web/src/components/ScanResults.tsx` — Results table with clickable frequencies
- Modify: `web/src/hooks/useSDR.ts` — Add scan control/status MQTT topics
- Modify: `sdr/src/vtms_sdr/mqtt_bridge.py` — Add scan command handling and progress reporting
- Modify: `sdr/src/vtms_sdr/session.py` — Expose scan operations via control queue

**Note:** This is a significant feature. The SDR backend currently runs scans as blocking CLI operations. Exposing scanning via MQTT requires making it interruptible and progress-reporting. Consider implementing as a separate MQTT topic namespace (`vtms/sdr/scan/...`).

---

## Part 5: Documentation & Code Quality

### Task 5.1 — Update SDR README (P1)

**Problem:** `sdr/README.md` lists 9 modules. The actual source tree has 18+ files including `dcs.py`, `autotune.py`, `channelizer.py`, `channel.py`, `state.py`, `mqtt_bridge.py`, `audio_ws.py`, `errors.py`, and `__init__.py`.

**Files:** `sdr/README.md`

**Fix:** Update the module table to list all modules. Add sections for:
- DCS (Digital-Coded Squelch) support with preset examples
- MQTT integration (topic structure, control commands)
- WebSocket audio streaming
- Auto-tune feature
- Channelizer (even if experimental)

---

### Task 5.2 — Replace bare `except Exception` catches (P2)

**Problem:** `cli.py:479`, `transcriber.py:508` — Bare exception catches mask bugs and make debugging harder.

**Files:** `sdr/src/vtms_sdr/cli.py`, `sdr/src/vtms_sdr/transcriber.py`

**Fix:** Replace with specific exception types. At minimum, separate `OSError` (I/O failures) from `ValueError` (data issues) from `RuntimeError` (state issues). Log the full traceback at DEBUG level.

---

### Task 5.3 — Add NaN/Inf guards to demodulator output (P2)

**Problem:** `demod.py:208-265` — No checks for NaN or Inf in demodulated audio. Corrupt IQ data (USB glitch, buffer overrun) could produce NaN that propagates silently through the recorder, transcriber, and audio stream.

**Files:** `sdr/src/vtms_sdr/demod.py`

**Fix:** After demodulation, add a fast check:
```python
if not np.isfinite(audio).all():
    audio = np.nan_to_num(audio, nan=0.0, posinf=0.0, neginf=0.0)
    logger.warning("NaN/Inf detected in demodulator output — replaced with silence")
```

---

### Task 5.4 — Expose channelizer via CLI (P3)

**Problem:** `channelizer.py` (116 lines) implements multi-channel DDC extraction from wideband IQ, but there's no CLI command to use it. The `channel.py` dataclass exists but isn't wired into any user-facing workflow.

**Files:** `sdr/src/vtms_sdr/cli.py`, `sdr/src/vtms_sdr/channelizer.py`

**Fix:** Add a `monitor-multi` or `record-multi` CLI command that accepts multiple frequency/modulation pairs and uses the channelizer to extract them from a single wideband capture. This would enable simultaneous monitoring of multiple channels with one RTL-SDR dongle.

---

## Implementation Priority

| Priority | Tasks | Effort | Impact |
|----------|-------|--------|--------|
| **P0** | 2.3 (MQTT propagation), 3.2 (mp3 docs) | Small | Correctness fixes |
| **P1** | 1.1 (Goertzel), 1.2 (FFT window), 2.1 (terminal guard), 2.2 (scroll), 3.1 (scan ETA), 4.1 (SSB), 5.1 (README) | Medium | Core usability + performance |
| **P2** | 1.3 (async write), 2.4 (autotune feedback), 2.5 (drop notification), 3.3 (error messages), 4.2 (keyboard shortcuts), 4.3 (presets), 5.2 (exceptions), 5.3 (NaN guard) | Medium-Large | Quality of life |
| **P3** | 1.4 (scan parallel), 4.4 (scan UI), 5.4 (channelizer CLI) | Large | Advanced features |

**Recommended implementation order:**
1. P0 tasks first (2.3, 3.2) — quick wins, correctness
2. P1 performance (1.1, 1.2) — measurable improvement
3. P1 usability (2.1, 2.2, 3.1) — daily workflow improvements
4. P1 parity (4.1, 5.1) — low effort, high visibility
5. P2 tasks by module locality (batch related changes)
6. P3 tasks as time permits
