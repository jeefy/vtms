# Priority Scan Mode

**Date:** 2026-04-04
**Status:** Proposed
**Goal:** Catch race comms on adjacent frequencies without missing primary channel traffic.

## Problem

Single-frequency monitoring misses transmissions on other race frequencies. Manual scanning requires operator attention during the race. The existing scan infrastructure (`ScanDialog`, `ScanResults`, frequency sweep) is designed for one-time discovery, not continuous monitoring.

## Design

### Concept

A "priority scan" mode that dwells on a primary frequency but hops to check a watchlist of secondary frequencies during silence gaps. When activity is detected on a secondary freq, the SDR stays there until the transmission ends, then returns to primary.

### Behavior

1. User configures a **primary frequency** and a **watchlist** of secondary frequencies (via MQTT control or CLI).
2. While squelch is open on primary, stay on primary (never hop mid-transmission).
3. When squelch has been closed for **dwell timeout** (default 2s), hop to the next watchlist frequency.
4. On each secondary frequency, dwell for **scan dwell** (default 300ms) to check for activity.
5. If activity detected on secondary: stay until squelch closes + hold time, then return to primary.
6. If no activity: hop to next secondary, or return to primary after cycling the full list.

### State Machine

```
PRIMARY_DWELL → (squelch closed > dwell_timeout) → SCANNING
SCANNING → (activity on secondary) → SECONDARY_DWELL
SCANNING → (no activity, list exhausted) → PRIMARY_DWELL
SECONDARY_DWELL → (squelch closed + hold) → PRIMARY_DWELL
```

### MQTT Interface

**Controls:**
- `set_priority_scan` — `{"enabled": true, "primary_freq": 146520000, "watchlist": [146580000, 462562500], "dwell_timeout_s": 2.0, "scan_dwell_s": 0.3}`
- Reuses existing `set_freq` internally for hops.

**State:**
- `priority_scan` — `{"enabled": true, "mode": "primary"|"scanning"|"secondary", "current_freq": 146520000}`

### Implementation Notes

- Frequency changes require ~50ms hardware settling (already handled by `_apply_control`).
- Demodulator state (`zi` filter coefficients) resets on frequency change — first block after hop may have transients. The existing glitch repair in `FMDemodulator` handles this.
- Recording continues across hops — WAV file captures audio from whichever frequency is active.
- Transcriptions are tagged with the active frequency.

### Scope

- New `PriorityScanController` class in `sdr/src/vtms_sdr/priority_scan.py`.
- Integration into `audio_stream()` generator in `session.py`.
- Web UI: small addition to `SDRControls` for watchlist management.
- No changes to demod, recorder, or transcriber.
