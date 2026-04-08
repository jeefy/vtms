# GoPro Dump Web Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Automate GoPro SD card dump via card detection on base-pi, running the full pipeline with MQTT progress/alerts, and a compact LiveView status panel.

**Architecture:** Express server polls for GoPro SD card insertion, spawns `vtms-gopro-dump --json-progress` as a child process, publishes progress to MQTT topics. Web UI subscribes to MQTT and displays a compact status widget. The Python CLI gains a `--json-progress` flag for structured output.

**Tech Stack:** Python (click), TypeScript (Express, React), MQTT (paho/mqtt.js), child_process

**Spec:** `docs/superpowers/specs/2026-04-07-gopro-dump-web-integration-design.md`

---

## File Structure

| Action | Path | Responsibility |
|--------|------|----------------|
| Create | `gopro-dump/src/vtms_gopro_dump/progress.py` | ProgressReporter class for JSON event output |
| Modify | `gopro-dump/src/vtms_gopro_dump/cli.py` | Add `--json-progress` flag, wire ProgressReporter |
| Modify | `gopro-dump/src/vtms_gopro_dump/transfer.py` | Accept progress callback |
| Modify | `gopro-dump/src/vtms_gopro_dump/preprocess.py` | Accept progress callback |
| Modify | `gopro-dump/src/vtms_gopro_dump/cleanup.py` | Accept progress callback |
| Create | `gopro-dump/tests/test_progress.py` | Tests for ProgressReporter |
| Create | `server/src/gopro-watcher.ts` | SD card detection + pipeline orchestration |
| Create | `server/tests/gopro-watcher.test.ts` | Tests for watcher module |
| Modify | `server/src/index.ts` | Start watcher on boot |
| Create | `web/src/hooks/useGoProDump.ts` | MQTT subscription hook for dump state |
| Create | `web/src/components/GoProDumpPanel.tsx` | Compact status widget |
| Create | `web/src/styles/gopro-dump.css` | Panel styles |
| Modify | `web/src/App.tsx` | Wire hook + pass to Shell |
| Modify | `web/src/components/Shell.tsx` | Accept + pass goProDump prop to LiveView |
| Modify | `web/src/views/LiveView.tsx` | Render GoProDumpPanel |

---

### Task 1: Python ProgressReporter + `--json-progress` Flag

**Goal:** Add structured JSON progress output to the gopro-dump CLI so the server can parse pipeline events from stdout.

**Files:**
- Create: `gopro-dump/src/vtms_gopro_dump/progress.py`
- Modify: `gopro-dump/src/vtms_gopro_dump/cli.py`
- Modify: `gopro-dump/src/vtms_gopro_dump/transfer.py`
- Modify: `gopro-dump/src/vtms_gopro_dump/preprocess.py`
- Modify: `gopro-dump/src/vtms_gopro_dump/cleanup.py`
- Create: `gopro-dump/tests/test_progress.py`

**Acceptance Criteria:**
- [ ] `ProgressReporter` emits one JSON object per line to a writable stream
- [ ] `--json-progress` flag accepted by CLI, suppresses human-readable output
- [ ] `transfer_files()` accepts optional `on_progress` callback, called per-file
- [ ] `preprocess_directory()` accepts optional `on_progress` callback, called per-merge/GPS
- [ ] `cleanup_dcim()` accepts optional `on_progress` callback
- [ ] JSON events match the spec: `stage`, `file`, `stage_done`, `merge`, `gps`, `done`, `error`
- [ ] Existing tests still pass (no breaking changes)
- [ ] Human-readable output unchanged when `--json-progress` not provided

**Verify:** `cd gopro-dump && uv run pytest -v`

**Steps:**

- [ ] **Step 1: Write tests for ProgressReporter**

Create `gopro-dump/tests/test_progress.py`:

```python
"""Tests for ProgressReporter JSON output."""

import json
import io

from vtms_gopro_dump.progress import ProgressReporter


class TestProgressReporter:
    def test_stage_event(self):
        buf = io.StringIO()
        pr = ProgressReporter(buf)
        pr.stage("transfer", "Starting transfer")

        line = buf.getvalue().strip()
        event = json.loads(line)
        assert event["event"] == "stage"
        assert event["stage"] == "transfer"
        assert event["message"] == "Starting transfer"

    def test_file_event(self):
        buf = io.StringIO()
        pr = ProgressReporter(buf)
        pr.file("copy", "GX010078.MP4", 4294967296, done=3, total=47)

        event = json.loads(buf.getvalue().strip())
        assert event["event"] == "file"
        assert event["action"] == "copy"
        assert event["file"] == "GX010078.MP4"
        assert event["bytes"] == 4294967296
        assert event["done"] == 3
        assert event["total"] == 47

    def test_stage_done_event(self):
        buf = io.StringIO()
        pr = ProgressReporter(buf)
        pr.stage_done("transfer", copied=45, skipped=2, failed=0, bytes=98765432100, elapsed=142.3)

        event = json.loads(buf.getvalue().strip())
        assert event["event"] == "stage_done"
        assert event["stage"] == "transfer"
        assert event["copied"] == 45

    def test_merge_event(self):
        buf = io.StringIO()
        pr = ProgressReporter(buf)
        pr.merge(["GX010078.MP4", "GX020078.MP4"], "2026-04-07_14-23-15.mp4")

        event = json.loads(buf.getvalue().strip())
        assert event["event"] == "merge"
        assert event["files"] == ["GX010078.MP4", "GX020078.MP4"]
        assert event["output"] == "2026-04-07_14-23-15.mp4"

    def test_gps_event(self):
        buf = io.StringIO()
        pr = ProgressReporter(buf)
        pr.gps("video.mp4", 342, "video.gpx")

        event = json.loads(buf.getvalue().strip())
        assert event["event"] == "gps"
        assert event["points"] == 342

    def test_done_event(self):
        buf = io.StringIO()
        pr = ProgressReporter(buf)
        pr.done("GoPro dump complete")

        event = json.loads(buf.getvalue().strip())
        assert event["event"] == "done"

    def test_error_event(self):
        buf = io.StringIO()
        pr = ProgressReporter(buf)
        pr.error("transfer", "No space left on device")

        event = json.loads(buf.getvalue().strip())
        assert event["event"] == "error"
        assert event["stage"] == "transfer"

    def test_multiple_events_are_newline_separated(self):
        buf = io.StringIO()
        pr = ProgressReporter(buf)
        pr.stage("transfer", "Starting")
        pr.done("Complete")

        lines = buf.getvalue().strip().split("\n")
        assert len(lines) == 2
        assert json.loads(lines[0])["event"] == "stage"
        assert json.loads(lines[1])["event"] == "done"
```

- [ ] **Step 2: Implement ProgressReporter**

Create `gopro-dump/src/vtms_gopro_dump/progress.py`:

```python
"""Structured JSON progress reporting for machine consumption."""

from __future__ import annotations

import json
import sys
from typing import IO, Any


class ProgressReporter:
    """Emits one JSON object per line for each pipeline event.

    Used with --json-progress to give the server parseable output.
    """

    def __init__(self, stream: IO[str] | None = None) -> None:
        self._stream = stream or sys.stdout

    def _emit(self, data: dict[str, Any]) -> None:
        self._stream.write(json.dumps(data) + "\n")
        self._stream.flush()

    def stage(self, stage: str, message: str) -> None:
        self._emit({"event": "stage", "stage": stage, "message": message})

    def file(self, action: str, file: str, bytes: int, *, done: int, total: int) -> None:
        self._emit({"event": "file", "action": action, "file": file, "bytes": bytes, "done": done, "total": total})

    def stage_done(self, stage: str, **kwargs: Any) -> None:
        self._emit({"event": "stage_done", "stage": stage, **kwargs})

    def merge(self, files: list[str], output: str) -> None:
        self._emit({"event": "merge", "files": files, "output": output})

    def gps(self, file: str, points: int, output: str) -> None:
        self._emit({"event": "gps", "file": file, "points": points, "output": output})

    def done(self, message: str) -> None:
        self._emit({"event": "done", "message": message})

    def error(self, stage: str, message: str) -> None:
        self._emit({"event": "error", "stage": stage, "message": message})
```

- [ ] **Step 3: Add on_progress callback to transfer_files**

In `gopro-dump/src/vtms_gopro_dump/transfer.py`, add an `on_progress` parameter:

```python
def transfer_files(
    source: Path,
    dest: Path,
    *,
    dry_run: bool = False,
    verbose: bool = False,
    on_progress: Any = None,
) -> TransferResult:
```

After computing `files = sorted(...)`, count total: `total = len(files)`. In the copy loop, after each successful copy/skip, call:

```python
if on_progress:
    on_progress("copy" if not skipped else "skip", src_file.name, src_size, done=idx + 1, total=total)
```

Use `enumerate(files)` to get `idx`.

- [ ] **Step 4: Add on_progress callback to preprocess_directory**

In `gopro-dump/src/vtms_gopro_dump/preprocess.py`, add `on_progress` parameter to `preprocess_directory()`. After each merge, call:

```python
if on_progress:
    on_progress("merge", [c.name for c in chapters], output_mp4.name)
```

After each GPS extraction, call:

```python
if on_progress:
    on_progress("gps", output_mp4.name, n_points, gpx_path.name)
```

- [ ] **Step 5: Add on_progress callback to cleanup_dcim**

In `gopro-dump/src/vtms_gopro_dump/cleanup.py`, add `on_progress` parameter. After each unlink, call:

```python
if on_progress:
    on_progress("delete", f.name)
```

- [ ] **Step 6: Wire --json-progress flag in cli.py**

In `gopro-dump/src/vtms_gopro_dump/cli.py`:

Add the option:
```python
@click.option("--json-progress", is_flag=True, hidden=True, help="Emit JSON progress to stdout (for machine consumption).")
```

Add `json_progress` to the function signature.

When `json_progress` is True, create a `ProgressReporter` and use it instead of `click.echo` for all stage output. Pass appropriate `on_progress` callbacks to `transfer_files()`, `preprocess_directory()`, and `cleanup_dcim()`.

Suppress all `click.echo` calls when `json_progress` is set (wrap them in `if not json_progress:`).

At the end, emit `reporter.done(...)` or `reporter.error(...)`.

- [ ] **Step 7: Verify all tests pass**

Run: `cd gopro-dump && uv run pytest -v`
Expected: All existing + new tests PASS

- [ ] **Step 8: Commit**

```bash
git add gopro-dump/src/vtms_gopro_dump/progress.py gopro-dump/src/vtms_gopro_dump/cli.py gopro-dump/src/vtms_gopro_dump/transfer.py gopro-dump/src/vtms_gopro_dump/preprocess.py gopro-dump/src/vtms_gopro_dump/cleanup.py gopro-dump/tests/test_progress.py
git commit -m "feat(gopro-dump): add --json-progress flag for machine-readable output

Adds ProgressReporter class and on_progress callbacks to transfer,
preprocess, and cleanup functions. When --json-progress is passed,
the CLI emits one JSON object per line for each pipeline event."
```

---

### Task 2: Server GoPro Watcher

**Goal:** Create the Express server module that polls for SD card insertion and spawns the gopro-dump pipeline with MQTT status publishing.

**Files:**
- Create: `server/src/gopro-watcher.ts`
- Create: `server/tests/gopro-watcher.test.ts`
- Modify: `server/src/index.ts`

**Acceptance Criteria:**
- [ ] `startGoProWatcher()` polls for GoPro SD card mount every N seconds
- [ ] Detection uses DCIM/ + MISC/ or Get_started_with_GoPro.url heuristic
- [ ] Spawns `vtms-gopro-dump --source <mount> --dest <dest> --json-progress` on detection
- [ ] Parses stdout JSON lines and publishes to MQTT topics
- [ ] Publishes `lemons/gopro/dump/status` with retain
- [ ] Publishes `lemons/gopro/dump/progress` without retain
- [ ] Publishes `lemons/gopro/dump/result` with retain on completion
- [ ] Publishes `lemons/alert/tx` on success/failure
- [ ] State machine prevents re-triggering while running
- [ ] `stopGoProWatcher()` clears interval and kills child process
- [ ] Watcher started in index.ts when `GOPRO_DUMP_ENABLED !== "false"`

**Verify:** `cd server && pnpm test -- --run gopro-watcher`

**Steps:**

- [ ] **Step 1: Write tests**

Create `server/tests/gopro-watcher.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { EventEmitter } from "events";

// Mock fs/promises and child_process before importing module
vi.mock("fs/promises", () => ({
  readdir: vi.fn(),
  access: vi.fn(),
}));

vi.mock("child_process", () => ({
  spawn: vi.fn(),
}));

import { readdir, access } from "fs/promises";
import { spawn } from "child_process";
import { detectGoProCard, startGoProWatcher, stopGoProWatcher } from "../src/gopro-watcher.js";

const mockReaddir = vi.mocked(readdir);
const mockAccess = vi.mocked(access);
const mockSpawn = vi.mocked(spawn);

describe("detectGoProCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns null when no mount points exist", async () => {
    mockReaddir.mockRejectedValue(new Error("ENOENT"));
    const result = await detectGoProCard();
    expect(result).toBeNull();
  });

  it("detects a GoPro card with DCIM + MISC", async () => {
    // /media has one child "GOPRO"
    mockReaddir.mockImplementation(async (dir) => {
      if (String(dir) === "/media") return ["GOPRO"] as any;
      if (String(dir) === "/mnt") return [] as any;
      if (String(dir) === "/run/media") throw new Error("ENOENT");
      return [] as any;
    });
    // DCIM and MISC exist
    mockAccess.mockResolvedValue(undefined);

    const result = await detectGoProCard();
    expect(result).toBe("/media/GOPRO");
  });

  it("returns null when DCIM missing", async () => {
    mockReaddir.mockImplementation(async (dir) => {
      if (String(dir) === "/media") return ["USB_DRIVE"] as any;
      return [] as any;
    });
    mockAccess.mockRejectedValue(new Error("ENOENT"));

    const result = await detectGoProCard();
    expect(result).toBeNull();
  });
});

describe("startGoProWatcher / stopGoProWatcher", () => {
  let mockMqtt: { publish: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    mockMqtt = { publish: vi.fn() };
  });

  afterEach(() => {
    stopGoProWatcher();
    vi.useRealTimers();
  });

  it("publishes idle status on start", () => {
    mockReaddir.mockRejectedValue(new Error("ENOENT"));
    startGoProWatcher(mockMqtt as any, { pollIntervalMs: 5000, dest: "/mnt/footage" });
    expect(mockMqtt.publish).toHaveBeenCalledWith(
      "lemons/gopro/dump/status",
      "idle",
      expect.objectContaining({ retain: true }),
    );
  });

  it("spawns pipeline when card detected", async () => {
    mockReaddir.mockImplementation(async (dir) => {
      if (String(dir) === "/media") return ["GOPRO"] as any;
      return [] as any;
    });
    mockAccess.mockResolvedValue(undefined);

    const mockChild = new EventEmitter() as any;
    mockChild.stdout = new EventEmitter();
    mockChild.stderr = new EventEmitter();
    mockChild.kill = vi.fn();
    mockSpawn.mockReturnValue(mockChild);

    startGoProWatcher(mockMqtt as any, { pollIntervalMs: 5000, dest: "/mnt/footage" });
    await vi.advanceTimersByTimeAsync(5000);

    expect(mockSpawn).toHaveBeenCalledWith(
      "vtms-gopro-dump",
      expect.arrayContaining(["--json-progress", "--source", "/media/GOPRO"]),
      expect.any(Object),
    );
  });
});
```

- [ ] **Step 2: Implement gopro-watcher.ts**

Create `server/src/gopro-watcher.ts`:

```typescript
/**
 * GoPro SD card watcher — detects card insertion, spawns dump pipeline,
 * publishes progress to MQTT.
 */

import { readdir, access } from "fs/promises";
import { spawn, type ChildProcess } from "child_process";
import { createInterface } from "readline";
import { join } from "path";
import type { MqttClient } from "mqtt";

const SEARCH_DIRS = ["/media", "/mnt", "/run/media"];
const PREFIX = "lemons/";

interface WatcherOptions {
  pollIntervalMs?: number;
  dest?: string;
  prefix?: string;
}

type WatcherState = "idle" | "running" | "error";

let pollTimer: ReturnType<typeof setInterval> | null = null;
let state: WatcherState = "idle";
let childProc: ChildProcess | null = null;

/**
 * Check if a directory looks like a GoPro SD card.
 * Must have DCIM/ and either MISC/ or Get_started_with_GoPro.url.
 */
async function isGoProCard(path: string): Promise<boolean> {
  try {
    await access(join(path, "DCIM"));
  } catch {
    return false;
  }
  try {
    await access(join(path, "MISC"));
    return true;
  } catch {
    // Fall through to check URL file
  }
  try {
    await access(join(path, "Get_started_with_GoPro.url"));
    return true;
  } catch {
    return false;
  }
}

/**
 * Scan mount points for a GoPro SD card.
 * Returns the mount path if exactly one found, null otherwise.
 */
export async function detectGoProCard(): Promise<string | null> {
  const found: string[] = [];

  for (const dir of SEARCH_DIRS) {
    let entries: string[];
    try {
      entries = await readdir(dir) as unknown as string[];
    } catch {
      continue;
    }
    for (const entry of entries) {
      const fullPath = join(dir, entry);
      if (await isGoProCard(fullPath)) {
        found.push(fullPath);
      }
    }
  }

  if (found.length === 1) return found[0];
  if (found.length > 1) {
    console.warn("[gopro-watcher] Multiple GoPro cards found:", found);
  }
  return null;
}

function publishMqtt(client: MqttClient, topic: string, payload: string, retain = false): void {
  client.publish(`${PREFIX}${topic}`, payload, { retain });
}

function runPipeline(client: MqttClient, mount: string, dest: string): void {
  state = "running";
  publishMqtt(client, "gopro/dump/status", "transferring", true);

  const child = spawn("vtms-gopro-dump", [
    "--source", mount,
    "--dest", dest,
    "--json-progress",
  ], { stdio: ["ignore", "pipe", "pipe"] });

  childProc = child;

  const rl = createInterface({ input: child.stdout! });
  let stderrBuf = "";

  rl.on("line", (line) => {
    try {
      const event = JSON.parse(line);

      // Update status on stage transitions
      if (event.event === "stage") {
        const statusMap: Record<string, string> = {
          transfer: "transferring",
          preprocess: "preprocessing",
          cleanup: "cleaning",
        };
        const status = statusMap[event.stage] ?? event.stage;
        publishMqtt(client, "gopro/dump/status", status, true);
      }

      // Forward all events as progress
      publishMqtt(client, "gopro/dump/progress", line);

      // Store result on stage_done
      if (event.event === "stage_done" || event.event === "done") {
        publishMqtt(client, "gopro/dump/result", line, true);
      }
    } catch {
      // Non-JSON line from ffmpeg or other subprocess — ignore
    }
  });

  child.stderr!.on("data", (chunk: Buffer) => {
    stderrBuf += chunk.toString();
  });

  child.on("close", (code) => {
    childProc = null;

    if (code === 0) {
      publishMqtt(client, "gopro/dump/status", "done", true);
      publishMqtt(client, "alert/tx", JSON.stringify({
        text: "GoPro dump complete",
        alert_type: "gopro_dump",
      }));
      // Reset to idle after 30s
      setTimeout(() => {
        if (state !== "running") {
          state = "idle";
          publishMqtt(client, "gopro/dump/status", "idle", true);
        }
      }, 30_000);
    } else {
      state = "error";
      const errMsg = stderrBuf.trim().slice(0, 200) || `Exit code ${code}`;
      publishMqtt(client, "gopro/dump/status", "error", true);
      publishMqtt(client, "gopro/dump/result", JSON.stringify({
        event: "error",
        stage: "pipeline",
        message: errMsg,
      }), true);
      publishMqtt(client, "alert/tx", JSON.stringify({
        text: `GoPro dump failed: ${errMsg.slice(0, 80)}`,
        alert_type: "gopro_dump",
      }));
      // Reset after 60s
      setTimeout(() => {
        if (state === "error") {
          state = "idle";
          publishMqtt(client, "gopro/dump/status", "idle", true);
        }
      }, 60_000);
    }
  });
}

export function startGoProWatcher(
  mqttClient: MqttClient,
  options: WatcherOptions = {},
): void {
  const intervalMs = options.pollIntervalMs ?? 5000;
  const dest = options.dest ?? "/mnt/footage";

  state = "idle";
  publishMqtt(mqttClient, "gopro/dump/status", "idle", true);

  pollTimer = setInterval(async () => {
    if (state !== "idle") return;

    const mount = await detectGoProCard();
    if (mount) {
      console.log("[gopro-watcher] GoPro card detected at", mount);
      runPipeline(mqttClient, mount, dest);
    }
  }, intervalMs);

  console.log(`[gopro-watcher] Polling every ${intervalMs / 1000}s, dest: ${dest}`);
}

export function stopGoProWatcher(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (childProc) {
    childProc.kill("SIGTERM");
    setTimeout(() => {
      if (childProc) childProc.kill("SIGKILL");
    }, 5000);
  }
  state = "idle";
}
```

- [ ] **Step 3: Wire watcher into server index.ts**

In `server/src/index.ts`, add the import at the top with other imports:

```typescript
import { startGoProWatcher, stopGoProWatcher } from "./gopro-watcher.js";
```

After the MQTT client is created (inside the `server.listen` callback), add:

```typescript
    // ── GoPro SD card watcher ────────────────────────────
    if (process.env.GOPRO_DUMP_ENABLED !== "false") {
      startGoProWatcher(mqttClient, {
        pollIntervalMs: parseInt(process.env.GOPRO_DUMP_POLL_S ?? "5", 10) * 1000,
        dest: process.env.GOPRO_DUMP_DEST ?? "/mnt/footage",
      });
    }
```

In the `shutdown()` function, add before `process.exit(0)`:

```typescript
    stopGoProWatcher();
```

- [ ] **Step 4: Verify tests pass**

Run: `cd server && pnpm test -- --run gopro-watcher`
Expected: All tests PASS

- [ ] **Step 5: Commit**

```bash
git add server/src/gopro-watcher.ts server/tests/gopro-watcher.test.ts server/src/index.ts
git commit -m "feat(server): add GoPro SD card watcher with MQTT progress

Polls for GoPro card insertion, spawns vtms-gopro-dump --json-progress,
parses stdout events, publishes to MQTT. Fires TTS alerts on
completion/failure. Wired into server startup."
```

---

### Task 3: Web UI GoPro Dump Panel

**Goal:** Create a compact status widget that subscribes to MQTT gopro/dump topics and displays pipeline progress in LiveView.

**Files:**
- Create: `web/src/hooks/useGoProDump.ts`
- Create: `web/src/components/GoProDumpPanel.tsx`
- Create: `web/src/styles/gopro-dump.css`
- Modify: `web/src/App.tsx`
- Modify: `web/src/components/Shell.tsx`
- Modify: `web/src/views/LiveView.tsx`

**Acceptance Criteria:**
- [ ] `useGoProDump` hook subscribes to `{prefix}gopro/dump/#` MQTT topics
- [ ] Hook parses status, progress, and result payloads
- [ ] `GoProDumpPanel` renders idle/transferring/preprocessing/cleaning/done/error states
- [ ] Transferring state shows file count progress
- [ ] Done state shows result summary
- [ ] Error state shows error message in red
- [ ] Panel wired into LiveView via Shell props
- [ ] Existing web tests still pass

**Verify:** `cd web && pnpm test:unit -- --run`

**Steps:**

- [ ] **Step 1: Create useGoProDump hook**

Create `web/src/hooks/useGoProDump.ts`:

```typescript
import { useState, useCallback, useRef, useEffect } from "react";
import { useMqttContext } from "../contexts/MqttContext";

export type DumpStatus = "idle" | "transferring" | "preprocessing" | "cleaning" | "done" | "error";

export interface DumpProgress {
  /** Current file being processed */
  file?: string;
  /** Files done so far */
  done?: number;
  /** Total files to process */
  total?: number;
  /** Bytes transferred so far */
  bytes?: number;
}

export interface DumpResult {
  copied?: number;
  skipped?: number;
  recordings?: number;
  gps_extracted?: number;
  gps_points?: number;
  deleted?: number;
  message?: string;
  error?: string;
}

export interface GoProDumpState {
  status: DumpStatus;
  progress: DumpProgress;
  result: DumpResult | null;
}

export function useGoProDump(topicPrefix: string): GoProDumpState {
  const [status, setStatus] = useState<DumpStatus>("idle");
  const [progress, setProgress] = useState<DumpProgress>({});
  const [result, setResult] = useState<DumpResult | null>(null);

  const prefixRef = useRef(topicPrefix);
  prefixRef.current = topicPrefix;

  const { subscribe } = useMqttContext();

  const handleMessage = useCallback((topic: string, payload: string) => {
    const prefix = prefixRef.current;
    const dumpPrefix = `${prefix}gopro/dump/`;

    if (!topic.startsWith(dumpPrefix)) return;

    const key = topic.slice(dumpPrefix.length);

    if (key === "status") {
      setStatus(payload as DumpStatus);
      if (payload === "idle") {
        setProgress({});
        setResult(null);
      }
    } else if (key === "progress") {
      try {
        const event = JSON.parse(payload);
        if (event.event === "file") {
          setProgress({
            file: event.file,
            done: event.done,
            total: event.total,
            bytes: event.bytes,
          });
        } else if (event.event === "stage_done") {
          setResult((prev) => ({ ...prev, ...event }));
        }
      } catch {
        // Ignore malformed payloads
      }
    } else if (key === "result") {
      try {
        const data = JSON.parse(payload);
        setResult((prev) => ({ ...prev, ...data }));
      } catch {
        // Ignore
      }
    }
  }, []);

  useEffect(() => {
    return subscribe(handleMessage);
  }, [subscribe, handleMessage]);

  return { status, progress, result };
}
```

- [ ] **Step 2: Create GoProDumpPanel component**

Create `web/src/components/GoProDumpPanel.tsx`:

```tsx
import type { GoProDumpState } from "../hooks/useGoProDump";
import "../styles/gopro-dump.css";

interface GoProDumpPanelProps {
  state: GoProDumpState;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function GoProDumpPanel({ state }: GoProDumpPanelProps) {
  const { status, progress, result } = state;

  if (status === "idle") {
    return (
      <div className="gopro-dump gopro-dump--idle">
        <span className="gopro-dump__icon">🎬</span>
        <span className="gopro-dump__text">No GoPro card detected</span>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="gopro-dump gopro-dump--error">
        <span className="gopro-dump__icon">🎬</span>
        <span className="gopro-dump__text">
          GoPro dump failed{result?.message ? `: ${result.message}` : ""}
        </span>
      </div>
    );
  }

  if (status === "done") {
    const parts: string[] = [];
    if (result?.copied) parts.push(`${result.copied} files`);
    if (result?.recordings) parts.push(`${result.recordings} recordings`);
    if (result?.gps_points) parts.push(`${result.gps_points} GPS points`);
    return (
      <div className="gopro-dump gopro-dump--done">
        <span className="gopro-dump__icon">🎬</span>
        <span className="gopro-dump__text">
          Dump complete{parts.length > 0 ? ` — ${parts.join(", ")}` : ""}
        </span>
      </div>
    );
  }

  // Running states: transferring, preprocessing, cleaning
  const labels: Record<string, string> = {
    transferring: "Copying files",
    preprocessing: "Merging & extracting GPS",
    cleaning: "Clearing SD card",
  };

  const label = labels[status] ?? status;
  let detail = "";

  if (status === "transferring" && progress.done != null && progress.total != null) {
    detail = `${progress.done} / ${progress.total}`;
    if (progress.bytes != null) detail += ` (${formatBytes(progress.bytes)})`;
  }

  const pct = progress.done != null && progress.total != null && progress.total > 0
    ? Math.round((progress.done / progress.total) * 100)
    : null;

  return (
    <div className="gopro-dump gopro-dump--running">
      <span className="gopro-dump__icon">🎬</span>
      <div className="gopro-dump__body">
        <span className="gopro-dump__text">{label}{detail ? ` — ${detail}` : ""}</span>
        {pct != null && (
          <div className="gopro-dump__bar">
            <div className="gopro-dump__bar-fill" style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Create styles**

Create `web/src/styles/gopro-dump.css`:

```css
.gopro-dump {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 0.75rem;
  border-radius: 6px;
  font-size: 0.8rem;
  background: var(--surface);
}

.gopro-dump--idle {
  opacity: 0.5;
}

.gopro-dump--error {
  background: rgba(248, 113, 113, 0.15);
  color: var(--red);
}

.gopro-dump--done {
  color: var(--green);
}

.gopro-dump--running {
  color: var(--accent);
}

.gopro-dump__icon {
  flex-shrink: 0;
}

.gopro-dump__body {
  flex: 1;
  min-width: 0;
}

.gopro-dump__text {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.gopro-dump__bar {
  height: 3px;
  background: var(--surface-alt);
  border-radius: 2px;
  margin-top: 0.25rem;
  overflow: hidden;
}

.gopro-dump__bar-fill {
  height: 100%;
  background: var(--accent);
  transition: width 0.3s ease;
  border-radius: 2px;
}
```

- [ ] **Step 4: Wire into App.tsx, Shell.tsx, and LiveView.tsx**

In `web/src/App.tsx`:
- Add import: `import { useGoProDump } from "./hooks/useGoProDump";`
- In `AppContent`, add hook: `const goProDump = useGoProDump(config.mqtt.topicPrefix);`
- Pass to Shell: `goProDump={goProDump}`

In `web/src/components/Shell.tsx`:
- Add import: `import type { GoProDumpState } from "../hooks/useGoProDump";`
- Add to `ShellProps`: `goProDump?: GoProDumpState;`
- Add to destructured params: `goProDump`
- Pass to LiveView: `goProDump={goProDump}`

In `web/src/views/LiveView.tsx`:
- Add import: `import { GoProDumpPanel } from "../components/GoProDumpPanel";`
- Add import: `import type { GoProDumpState } from "../hooks/useGoProDump";`
- Add to `LiveViewProps`: `goProDump?: GoProDumpState;`
- Render inside Layout, after sdr: `{props.goProDump && <GoProDumpPanel state={props.goProDump} />}`

- [ ] **Step 5: Verify tests pass**

Run: `cd web && pnpm test:unit -- --run`
Expected: All tests PASS

- [ ] **Step 6: Commit**

```bash
git add web/src/hooks/useGoProDump.ts web/src/components/GoProDumpPanel.tsx web/src/styles/gopro-dump.css web/src/App.tsx web/src/components/Shell.tsx web/src/views/LiveView.tsx
git commit -m "feat(web): add GoPro dump status panel to LiveView

Subscribes to MQTT gopro/dump/# topics, displays compact status widget
with progress bar during transfer and result summary on completion."
```
