import { describe, it, expect, vi, beforeEach } from "vitest";
import { StreamManager } from "../stream-manager.js";
import * as child_process from "node:child_process";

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

vi.mock("ws", () => {
  class MockWebSocketServer {
    on = vi.fn();
    close = vi.fn();
    clients = new Set();
    constructor(_opts?: unknown) {}
  }
  return {
    WebSocketServer: MockWebSocketServer,
    WebSocket: { OPEN: 1 },
  };
});

// Mock fetch so requestGoProStream doesn't make real HTTP calls
const mockFetch = vi.fn(() =>
  Promise.resolve({ ok: true, status: 200 } as Response),
);
vi.stubGlobal("fetch", mockFetch);

describe("StreamManager", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockResolvedValue({ ok: true, status: 200 } as Response);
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
