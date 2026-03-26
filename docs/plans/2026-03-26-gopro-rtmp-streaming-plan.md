# GoPro RTMP Streaming Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Enable GoPro Hero 9 live video streaming to the dashboard via RTMP ingest on car-pi and RTMP pull on base-pi.

**Architecture:** GoPro pushes RTMP to MediaMTX on car-pi (`rtmp://10.42.0.1:1935/live`). Base-pi's StreamManager pulls from that RTMP source over Tailscale, transcodes to MPEG1 via FFmpeg, and broadcasts over WebSocket to the browser.

**Tech Stack:** MediaMTX (Docker), FFmpeg, TypeScript (server), Ansible/Jinja2 (deploy)

---

### Task 1: Add `gopro.rtmpSource` to server config

**Files:**
- Modify: `server/src/config-store.ts:46` (AppConfig interface)
- Modify: `server/src/config-store.ts:60-63` (DEFAULT_CONFIG gopro section)
- Modify: `server/src/config-store.ts:235-237` (validation)
- Test: `server/src/__tests__/config-store.test.ts` (create)

**Step 1: Write test for rtmpSource in config**

Create `server/src/__tests__/config-store.test.ts`:

```typescript
import { describe, it, expect } from "vitest";
import { ConfigStore } from "../config-store.js";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

describe("ConfigStore", () => {
  let dir: string;

  function makeStore(): ConfigStore {
    dir = mkdtempSync(join(tmpdir(), "vtms-cfg-"));
    return new ConfigStore(join(dir, "config.json"));
  }

  it("default config includes gopro.rtmpSource", () => {
    const store = makeStore();
    const cfg = store.get();
    expect(cfg.gopro).toHaveProperty("rtmpSource");
    expect(typeof cfg.gopro.rtmpSource).toBe("string");
    rmSync(dir, { recursive: true });
  });

  it("validates gopro.rtmpSource is a string", () => {
    const store = makeStore();
    const cfg = store.get();
    (cfg.gopro as Record<string, unknown>).rtmpSource = 123;
    expect(() => store.set(cfg)).toThrow("gopro.rtmpSource must be a string");
    rmSync(dir, { recursive: true });
  });
});
```

**Step 2: Run test to verify it fails**

Run: `cd server && npx vitest run src/__tests__/config-store.test.ts`
Expected: FAIL — `rtmpSource` not in interface/defaults yet.

**Step 3: Add rtmpSource to AppConfig and defaults**

In `server/src/config-store.ts`:

1. Update the `gopro` type in `AppConfig` (line 46):
```typescript
gopro: { apiUrl: string; streamWsUrl: string; rtmpSource: string };
```

2. Update `DEFAULT_CONFIG.gopro` (lines 60-63):
```typescript
gopro: {
  apiUrl: "http://localhost:3001",
  streamWsUrl: "ws://localhost:9002",
  rtmpSource: process.env.GOPRO_RTMP_SOURCE ?? "",
},
```

3. Add validation after line 237:
```typescript
if (typeof gopro.rtmpSource !== "string") throw new Error("gopro.rtmpSource must be a string");
```

**Step 4: Run test to verify it passes**

Run: `cd server && npx vitest run src/__tests__/config-store.test.ts`
Expected: PASS

**Step 5: Run full server test suite**

Run: `cd server && npx vitest run`
Expected: All tests pass.

**Step 6: Commit**

```bash
git add server/src/config-store.ts server/src/__tests__/config-store.test.ts
git commit -m "feat(server): add gopro.rtmpSource to app config"
```

---

### Task 2: Update StreamManager to use RTMP source

**Files:**
- Modify: `server/src/stream-manager.ts:1-101` (constructor, spawnFfmpeg, requestGoProStream)
- Test: `server/src/__tests__/stream-manager.test.ts` (create)

**Step 1: Write test for RTMP source in FFmpeg args**

Create `server/src/__tests__/stream-manager.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { StreamManager } from "../stream-manager.js";
import * as child_process from "node:child_process";

// Mock child_process.spawn
vi.mock("node:child_process", () => ({
  spawn: vi.fn(() => {
    const proc = {
      stdout: { on: vi.fn() },
      stderr: { on: vi.fn() },
      on: vi.fn(),
      kill: vi.fn(),
      killed: false,
    };
    return proc;
  }),
}));

// Mock ws
vi.mock("ws", () => ({
  WebSocketServer: vi.fn(() => ({
    on: vi.fn(),
    close: vi.fn(),
    clients: new Set(),
  })),
  WebSocket: { OPEN: 1 },
}));

describe("StreamManager", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("uses rtmpSource as FFmpeg input when provided", async () => {
    const mgr = new StreamManager("rtmp://100.1.2.3:1935/live");
    mgr.init();
    await mgr.startStream();

    const spawnCall = vi.mocked(child_process.spawn).mock.calls[0];
    expect(spawnCall[0]).toBe("ffmpeg");
    expect(spawnCall[1]).toContain("rtmp://100.1.2.3:1935/live");
    expect(spawnCall[1]).not.toContain("udp://@0.0.0.0:8554");
    mgr.destroy();
  });

  it("falls back to UDP input when rtmpSource is empty", async () => {
    const mgr = new StreamManager("");
    mgr.init();
    await mgr.startStream();

    const spawnCall = vi.mocked(child_process.spawn).mock.calls[0];
    expect(spawnCall[1]).toContain("udp://@0.0.0.0:8554");
    mgr.destroy();
  });
});
```

**Step 2: Run test to verify it fails**

Run: `cd server && npx vitest run src/__tests__/stream-manager.test.ts`
Expected: FAIL — `StreamManager` constructor doesn't accept `rtmpSource` yet.

**Step 3: Update StreamManager**

Replace `server/src/stream-manager.ts`:

1. Add constructor that accepts `rtmpSource`:
```typescript
export class StreamManager {
  private wss: WebSocketServer | null = null;
  private ffmpeg: ChildProcess | null = null;
  private backoffMs = 1000;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private readonly rtmpSource: string;

  constructor(rtmpSource: string = "") {
    this.rtmpSource = rtmpSource;
  }
```

2. Update `spawnFfmpeg` to use rtmpSource (line 91-92):
```typescript
  private get ffmpegInput(): string {
    return this.rtmpSource || "udp://@0.0.0.0:8554";
  }

  private spawnFfmpeg(): void {
    if (!this.running) return;

    const input = this.ffmpegInput;
    console.log(`Spawning FFmpeg with input: ${input}`);
    const proc = spawn("ffmpeg", [
      "-i", input,
      "-f", "mpegts",
      "-codec:v", "mpeg1video",
      "-b:v", "1500k",
      "-r", "30",
      "-s", "640x480",
      "-bf", "0",
      "-q:v", "5",
      "pipe:1",
    ], { stdio: ["ignore", "pipe", "pipe"] });
```

3. Make `requestGoProStream` best-effort in `startStream`:
```typescript
  async startStream(): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.backoffMs = 1000;

    // Best-effort: try GoPro API but don't fail if unreachable
    await this.requestGoProStream();
    this.spawnFfmpeg();
  }
```

4. Remove `requestGoProStream` from `scheduleReconnect` (it only retries FFmpeg):
```typescript
  private scheduleReconnect(): void {
    this.clearReconnect();
    console.log(`Reconnecting FFmpeg in ${this.backoffMs}ms...`);
    this.reconnectTimer = setTimeout(() => {
      this.spawnFfmpeg();
      this.backoffMs = Math.min(this.backoffMs * 2, 30_000);
    }, this.backoffMs);
  }
```

**Step 4: Update index.ts to pass rtmpSource**

In `server/src/index.ts`, update line 21 where `StreamManager` is instantiated:

```typescript
const streamManager = new StreamManager(configStore.get().gopro.rtmpSource);
```

Add import for `configStore` if not already present (it should be — check existing imports).

**Step 5: Run tests**

Run: `cd server && npx vitest run`
Expected: All pass.

**Step 6: Type-check**

Run: `cd server && npx tsc --noEmit`
Expected: No errors.

**Step 7: Commit**

```bash
git add server/src/stream-manager.ts server/src/index.ts server/src/__tests__/stream-manager.test.ts
git commit -m "feat(server): use RTMP source for GoPro stream instead of UDP"
```

---

### Task 3: Add MediaMTX to car-pi docker-compose

**Files:**
- Modify: `deploy/roles/car_pi/templates/docker-compose.yml.j2`
- Modify: `deploy/group_vars/all.yml`

**Step 1: Add Ansible vars**

In `deploy/group_vars/all.yml`, add:
```yaml
gopro_rtmp_source: ""  # Set to rtmp://<car-pi-tailscale-ip>:1935/live once known
```

**Step 2: Add mediamtx service to car-pi compose template**

In `deploy/roles/car_pi/templates/docker-compose.yml.j2`, add after the `vtms-ota` service:

```yaml
  mediamtx:
    image: bluenviron/mediamtx:latest
    container_name: mediamtx
    restart: always
    network_mode: host
    environment:
      - MTX_RTSP=no
      - MTX_HLS=no
      - MTX_WEBRTC=no
      - MTX_SRT=no
      - MTX_RTMPADDRESS=:1935
    labels:
      - "com.centurylinklabs.watchtower.enable=true"
```

**Step 3: Inject GOPRO_RTMP_SOURCE into base-pi compose**

In `deploy/roles/base_pi/templates/docker-compose.yml.j2`, add to vtms-web environment:
```yaml
      - GOPRO_RTMP_SOURCE={{ gopro_rtmp_source | default('') }}
```

**Step 4: Commit**

```bash
git add deploy/
git commit -m "feat(deploy): add MediaMTX RTMP ingest to car-pi, pass RTMP source to base-pi"
```

---

### Task 4: Build, push, and verify

**Step 1: Type-check and test**

Run: `cd server && npx tsc --noEmit && npx vitest run`
Expected: All pass.

**Step 2: Build and push web image**

Run: `make image-web-push`
Expected: Build succeeds, image pushed to registry.

**Step 3: Local smoke test with test RTMP stream**

In one terminal, run MediaMTX:
```bash
docker run --rm -it --network=host \
  -e MTX_RTSP=no -e MTX_HLS=no -e MTX_WEBRTC=no -e MTX_SRT=no \
  bluenviron/mediamtx:latest
```

In another terminal, push a test pattern:
```bash
ffmpeg -re -f lavfi -i testsrc=size=640x480:rate=30 -c:v libx264 -f flv rtmp://localhost:1935/live
```

Start the server with RTMP source:
```bash
cd server && GOPRO_RTMP_SOURCE=rtmp://localhost:1935/live npx tsx src/index.ts
```

Verify: open dashboard, click Start Stream, confirm video appears.

**Step 4: Commit any fixes**

If smoke test reveals issues, fix and commit.
