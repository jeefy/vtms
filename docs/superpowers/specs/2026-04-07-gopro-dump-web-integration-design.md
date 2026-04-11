# GoPro Dump Web Integration

**Date:** 2026-04-07
**Status:** Draft
**Goal:** Automate GoPro SD card dump via SD card detection on base-pi, running the full pipeline (transfer, preprocess, clear) without user interaction, with MQTT status/alerts.

## Problem

The gopro-dump tool is a CLI-only Python script. Only one team member can operate it. At the track, we need anyone to be able to plug in a GoPro SD card and have footage automatically dumped, merged, GPS-extracted, and the card cleared — ready to go back in the camera.

## Architecture

```
SD Card Reader (base-pi) ──── External SSD (/mnt/footage)

Express Server (gopro-dump-api.ts)
  ├─ Poll loop (5s) scans /media/, /mnt/, /run/media/ for GoPro card
  ├─ On detection: spawn vtms-gopro-dump --json-progress
  ├─ Parse stdout JSON lines → publish MQTT progress
  ├─ On success: publish alert + "done" status
  └─ On failure: publish alert + "error" status

MQTT Topics
  ├─ lemons/gopro/dump/status    (retained: idle|transferring|preprocessing|cleaning|done|error)
  ├─ lemons/gopro/dump/progress  (non-retained: per-file/per-stage JSON)
  ├─ lemons/gopro/dump/result    (retained: final summary JSON)
  └─ lemons/alert/tx             (non-retained: completion/failure TTS alert)

Web UI (GoProDumpPanel in LiveView)
  └─ Subscribes to lemons/gopro/dump/# via MqttContext
     └─ Displays status, progress bar, result summary
```

## SD Card Detection

The server polls every `GOPRO_DUMP_POLL_S` seconds (default 5). Detection uses the same heuristics as the Python `discover.py`:

1. Scan `/media/`, `/mnt/`, `/run/media/` for subdirectories
2. Check each for `DCIM/` directory AND (`MISC/` directory OR `Get_started_with_GoPro.url` file)
3. If exactly one match: GoPro card found
4. If zero or multiple: no action (log warning for multiple)

Detection uses `fs.readdir` + `fs.access` — no inotify, no udev, no shell commands.

### State Machine

```
IDLE ──(card detected)──→ RUNNING ──(exit 0)──→ IDLE
                              │
                          (non-zero exit)
                              │
                              ▼
                           ERROR ──(card removed or 60s timeout)──→ IDLE
```

Prevents re-triggering while running. Resets on card removal or timeout after error.

## CLI Changes (gopro-dump)

### New flag: `--json-progress`

When passed, the CLI emits one JSON object per line to stdout for each significant event. Human-readable output remains the default (no breaking change).

**Event types:**

```jsonl
{"event":"stage","stage":"transfer","message":"Starting transfer"}
{"event":"file","action":"copy","file":"GX010078.MP4","bytes":4294967296,"done":3,"total":47}
{"event":"file","action":"skip","file":"GX010079.MP4","bytes":2147483648,"done":4,"total":47}
{"event":"stage_done","stage":"transfer","copied":45,"skipped":2,"failed":0,"bytes":98765432100,"elapsed":142.3}
{"event":"stage","stage":"preprocess","message":"Starting preprocessing"}
{"event":"merge","files":["GX010078.MP4","GX020078.MP4","GX030078.MP4"],"output":"2026-04-07_14-23-15.mp4"}
{"event":"gps","file":"2026-04-07_14-23-15.mp4","points":342,"output":"2026-04-07_14-23-15.gpx"}
{"event":"stage_done","stage":"preprocess","recordings":3,"gps_extracted":3,"gps_points":891,"sidecars_removed":12}
{"event":"stage","stage":"cleanup","message":"Clearing SD card"}
{"event":"stage_done","stage":"cleanup","deleted":47}
{"event":"done","message":"GoPro dump complete"}
```

**Error:**
```jsonl
{"event":"error","stage":"transfer","message":"Copy failed: [Errno 28] No space left on device"}
```

**Implementation:** Add a `ProgressReporter` class that the CLI passes into `transfer_files()`, `preprocess()`, and `cleanup_dcim()` as a callback. When `--json-progress` is set, the reporter emits JSON to stdout. When not set, existing print behavior is unchanged.

## Server Component

### New file: `server/src/gopro-dump-api.ts`

Exports `startGoProWatcher(mqttClient)`, called from `index.ts` during startup.

**Responsibilities:**
- Poll for GoPro card mount (setInterval)
- Spawn `vtms-gopro-dump` child process with `--json-progress`
- Parse stdout line-by-line, publish to MQTT
- Publish alerts on completion/failure
- Clean shutdown (clear interval, kill child process)

**Configuration (env vars):**

| Variable | Default | Purpose |
|----------|---------|---------|
| `GOPRO_DUMP_DEST` | `/mnt/footage` | SSD destination path |
| `GOPRO_DUMP_ENABLED` | `true` | Disable watcher entirely |
| `GOPRO_DUMP_POLL_S` | `5` | Detection poll interval |

**Integration in `index.ts`:**
```typescript
if (process.env.GOPRO_DUMP_ENABLED !== "false") {
  startGoProWatcher(mqttClient);
}
```

No Express routes. No database. No REST API. Pure MQTT output.

### MQTT Topics

| Topic | Payload | Retain | Purpose |
|-------|---------|--------|---------|
| `lemons/gopro/dump/status` | `"idle"` / `"transferring"` / `"preprocessing"` / `"cleaning"` / `"done"` / `"error"` | Yes | Current pipeline state |
| `lemons/gopro/dump/progress` | `{"stage":"transfer","copied":12,"total":47,"bytes":1234567}` | No | Per-event progress |
| `lemons/gopro/dump/result` | Full summary JSON | Yes | Final result (persists until next dump) |
| `lemons/alert/tx` | `{"text":"GoPro dump complete, 3 recordings","alert_type":"gopro_dump"}` | No | TTS alert on completion/failure |

### Child Process Management

- Spawned via `child_process.spawn('vtms-gopro-dump', args)`
- stdout: line-buffered JSON parsing via readline interface
- stderr: captured, included in error alerts
- Exit code 0 = success, non-zero = failure
- SIGTERM on server shutdown, SIGKILL after 5s timeout

## Web UI Panel

### `GoProDumpPanel` — compact status widget in LiveView

**Hook:** `web/src/hooks/useGoProDump.ts`
- Subscribes to `lemons/gopro/dump/#` via existing `MqttContext`
- Maintains state: `{ status, progress, result, error }`
- Resets result display to idle after 30s of "done" state

**Component:** `web/src/components/GoProDumpPanel.tsx`

**Display states:**
- **Idle:** Dimmed one-liner "No GoPro card detected"
- **Transferring:** Progress bar with `12 / 47 files, 45.2 GB`, current filename
- **Preprocessing:** "Merging 3 recordings, extracting GPS..."
- **Cleaning:** "Clearing SD card..."
- **Done:** "Dump complete — 3 recordings, 891 GPS points" (auto-fades to idle after 30s)
- **Error:** Red banner with error message, persists until card removed

**Styles:** `web/src/styles/gopro-dump.css` — BEM pattern matching existing panels.

## Retained Components (unchanged)

| Component | Role |
|-----------|------|
| `gopro-dump/src/vtms_gopro_dump/discover.py` | Card detection logic (server reimplements in TS for polling) |
| `gopro-dump/src/vtms_gopro_dump/transfer.py` | File copy with date organization |
| `gopro-dump/src/vtms_gopro_dump/preprocess.py` | Chapter merge, GPS extract, sidecar cleanup |
| `gopro-dump/src/vtms_gopro_dump/cleanup.py` | Safe card clearing |
| `gopro-dump/src/vtms_gopro_dump/gps.py` | GPMF parsing and GPX generation |

## Docker / Deploy Changes

- base-pi docker-compose: mount SD card reader device and SSD into vtms-server container
- Add `GOPRO_DUMP_DEST`, `GOPRO_DUMP_ENABLED` env vars to server service
- Ensure `vtms-gopro-dump` CLI is available in the server container (install gopro-dump package or mount it)

## Testing Strategy

- **gopro-dump CLI:** Unit tests for `ProgressReporter` JSON output, integration test for `--json-progress` flag with mock filesystem
- **Server watcher:** Unit tests for card detection logic, mock `child_process.spawn` for pipeline orchestration, MQTT publish verification
- **Web UI:** Unit test for `useGoProDump` hook with mock MQTT messages, component render tests for each display state
- **Existing tests:** All gopro-dump tests remain unchanged (no breaking changes to existing functions)
