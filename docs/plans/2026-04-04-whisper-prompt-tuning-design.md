# Runtime Whisper Prompt Tuning

**Date:** 2026-04-04
**Status:** Proposed
**Goal:** Improve transcription accuracy by feeding Whisper race-specific vocabulary at runtime.

## Problem

Whisper's transcription accuracy degrades on motorsport radio comms due to:
- Unfamiliar proper nouns (team names, driver names, track names)
- Motorsport jargon ("yellow flag", "black flag", "hot pit", "stint")
- Noisy FM radio audio with crosstalk and engine noise
- Short, clipped transmissions with poor SNR

Whisper's `initial_prompt` parameter conditions the decoder to expect specific vocabulary, dramatically improving accuracy on domain-specific audio.

## Design

### Current State

The transcriber (`sdr/src/vtms_sdr/transcriber.py`) already accepts a `--prompt` CLI flag with a default motorsport prompt. However:
- The prompt is static — set once at CLI launch.
- There's no way to update it mid-session.
- The default prompt is generic — no team/driver-specific terms.

### Changes

1. **MQTT control for prompt updates:**
   - `set_whisper_prompt` — replaces the full prompt string.
   - `append_whisper_prompt` — appends terms to the existing prompt (convenient for adding names).

2. **Prompt file support:**
   - `--prompt-file` CLI option loads prompt from a text file.
   - Enables pre-race preparation: write a file with team names, driver numbers, flag terminology, track-specific terms.
   - File is read once at startup (not watched for changes — use MQTT for mid-session updates).

3. **Prompt template with placeholders:**
   - Default prompt becomes a template: `"Race radio communications. Teams: {teams}. Drivers: {drivers}. {custom}"`
   - `set_whisper_teams` and `set_whisper_drivers` controls populate specific sections.
   - Keeps the base motorsport context while adding race-specific terms.

### Example Prompt

```
Race radio communications between pit crew and drivers. Teams: Eyesore Racing,
Vodden the Hell, Speed Racer. Drivers: Car 42 Jeff, Car 42 Mike, Car 17 Sarah.
Common terms: yellow flag, black flag, full course caution, hot pit, cold pit,
stint, driver change, fuel splash, brake fade, tire wear, lap time, split.
```

### MQTT Interface

**Controls:**
- `set_whisper_prompt` — full prompt string replacement
- `set_whisper_teams` — comma-separated team names
- `set_whisper_drivers` — comma-separated "Car N Name" entries

**State:**
- `whisper_prompt` — current active prompt (truncated to 200 chars for MQTT)

### Implementation Notes

- Whisper's `initial_prompt` is per-transcription-call, so changes take effect on the next squelch close → transcribe cycle. No restart needed.
- Prompt length affects Whisper's token budget — keep prompts under ~200 words.
- The `Transcriber` class needs a `set_prompt()` method; threading is safe since the prompt is read atomically at transcription time.

### Scope

- Modify `Transcriber` class to support dynamic prompt updates.
- Add `--prompt-file` to CLI.
- Add `set_whisper_prompt`/`set_whisper_teams`/`set_whisper_drivers` to `_apply_control()`.
- No web UI changes needed (MQTT controls work from any client).
- Optional follow-up: prompt editor in web UI.
