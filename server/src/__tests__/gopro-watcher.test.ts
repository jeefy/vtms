import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { EventEmitter } from "events";
import { PassThrough } from "stream";

vi.mock("fs/promises", () => ({
  readdir: vi.fn(),
  access: vi.fn(),
}));

vi.mock("child_process", () => ({
  spawn: vi.fn(),
}));

import { readdir, access } from "fs/promises";
import { spawn } from "child_process";
import {
  detectGoProCard,
  startGoProWatcher,
  stopGoProWatcher,
  _getState,
} from "../gopro-watcher.js";

const mockReaddir = vi.mocked(readdir);
const mockAccess = vi.mocked(access);
const mockSpawn = vi.mocked(spawn);

function makeMockMqtt() {
  return { publish: vi.fn() } as unknown as import("mqtt").MqttClient;
}

/** Create a mock ChildProcess with proper PassThrough streams for stdout/stderr. */
function makeMockChild() {
  const child = new EventEmitter() as any;
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.kill = vi.fn();
  return child;
}

describe("detectGoProCard", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns null when no mount points exist", async () => {
    mockReaddir.mockRejectedValue(new Error("ENOENT"));
    expect(await detectGoProCard()).toBeNull();
  });

  it("detects a GoPro card with DCIM + MISC", async () => {
    mockReaddir.mockImplementation(async (dir) => {
      if (String(dir) === "/media") return ["GOPRO"] as any;
      if (String(dir) === "/mnt") return [] as any;
      if (String(dir) === "/run/media") throw new Error("ENOENT");
      return [] as any;
    });
    mockAccess.mockResolvedValue(undefined);
    expect(await detectGoProCard()).toBe("/media/GOPRO");
  });

  it("detects a GoPro card with DCIM + Get_started_with_GoPro.url", async () => {
    mockReaddir.mockImplementation(async (dir) => {
      if (String(dir) === "/media") return ["SD_CARD"] as any;
      return [] as any;
    });
    // DCIM exists, MISC does not, Get_started_with_GoPro.url exists
    mockAccess.mockImplementation(async (path) => {
      const p = String(path);
      if (p.endsWith("DCIM")) return undefined;
      if (p.endsWith("MISC")) throw new Error("ENOENT");
      if (p.endsWith("Get_started_with_GoPro.url")) return undefined;
      throw new Error("ENOENT");
    });
    expect(await detectGoProCard()).toBe("/media/SD_CARD");
  });

  it("returns null when DCIM missing", async () => {
    mockReaddir.mockImplementation(async (dir) => {
      if (String(dir) === "/media") return ["USB_DRIVE"] as any;
      return [] as any;
    });
    mockAccess.mockRejectedValue(new Error("ENOENT"));
    expect(await detectGoProCard()).toBeNull();
  });

  it("detects a GoPro card two levels deep (udisks2 mount)", async () => {
    mockReaddir.mockImplementation(async (dir) => {
      if (String(dir) === "/media") return [] as any;
      if (String(dir) === "/mnt") return [] as any;
      if (String(dir) === "/run/media") return ["root"] as any;
      if (String(dir) === "/run/media/root") return ["9C33-6BBD"] as any;
      return [] as any;
    });
    mockAccess.mockImplementation(async (path) => {
      const p = String(path);
      // /run/media/root is not a GoPro card, but /run/media/root/9C33-6BBD is
      if (p === "/run/media/root/DCIM") throw new Error("ENOENT");
      if (p === "/run/media/root/9C33-6BBD/DCIM") return undefined;
      if (p === "/run/media/root/9C33-6BBD/MISC") return undefined;
      throw new Error("ENOENT");
    });
    expect(await detectGoProCard()).toBe("/run/media/root/9C33-6BBD");
  });

  it("returns null when multiple GoPro cards found", async () => {
    mockReaddir.mockImplementation(async (dir) => {
      if (String(dir) === "/media") return ["GOPRO1", "GOPRO2"] as any;
      return [] as any;
    });
    mockAccess.mockResolvedValue(undefined);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await detectGoProCard()).toBeNull();
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("Multiple"),
      expect.any(Array),
    );
    warnSpy.mockRestore();
  });
});

describe("startGoProWatcher / stopGoProWatcher", () => {
  let mockMqtt: ReturnType<typeof makeMockMqtt>;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    mockMqtt = makeMockMqtt();
  });

  afterEach(() => {
    stopGoProWatcher();
    vi.useRealTimers();
  });

  it("publishes idle status on start", () => {
    mockReaddir.mockRejectedValue(new Error("ENOENT"));
    startGoProWatcher(mockMqtt, { pollIntervalMs: 5000, dest: "/mnt/footage" });
    expect(mockMqtt.publish).toHaveBeenCalledWith(
      "lemons/gopro/dump/status",
      "idle",
      expect.objectContaining({ retain: true }),
    );
  });

  it("does not spawn when no card detected", async () => {
    mockReaddir.mockRejectedValue(new Error("ENOENT"));
    startGoProWatcher(mockMqtt, { pollIntervalMs: 5000, dest: "/mnt/footage" });
    await vi.advanceTimersByTimeAsync(5000);
    expect(mockSpawn).not.toHaveBeenCalled();
  });

  it("spawns pipeline when card detected", async () => {
    mockReaddir.mockImplementation(async (dir) => {
      if (String(dir) === "/media") return ["GOPRO"] as any;
      return [] as any;
    });
    mockAccess.mockResolvedValue(undefined);

    const mockChild = makeMockChild();
    mockSpawn.mockReturnValue(mockChild);

    startGoProWatcher(mockMqtt, { pollIntervalMs: 5000, dest: "/mnt/footage" });
    await vi.advanceTimersByTimeAsync(5000);

    expect(mockSpawn).toHaveBeenCalledWith(
      "vtms-gopro-dump",
      expect.arrayContaining(["--json-progress", "--source", "/media/GOPRO"]),
      expect.any(Object),
    );
  });

  it("does not spawn a second time while running", async () => {
    mockReaddir.mockImplementation(async (dir) => {
      if (String(dir) === "/media") return ["GOPRO"] as any;
      return [] as any;
    });
    mockAccess.mockResolvedValue(undefined);

    const mockChild = makeMockChild();
    mockSpawn.mockReturnValue(mockChild);

    startGoProWatcher(mockMqtt, { pollIntervalMs: 1000, dest: "/mnt/footage" });
    await vi.advanceTimersByTimeAsync(1000);
    expect(mockSpawn).toHaveBeenCalledTimes(1);

    // Still running -- should not re-spawn
    await vi.advanceTimersByTimeAsync(1000);
    expect(mockSpawn).toHaveBeenCalledTimes(1);
  });

  it("publishes progress and status on JSON lines from child", async () => {
    mockReaddir.mockImplementation(async (dir) => {
      if (String(dir) === "/media") return ["GOPRO"] as any;
      return [] as any;
    });
    mockAccess.mockResolvedValue(undefined);

    const mockChild = makeMockChild();
    mockSpawn.mockReturnValue(mockChild);

    startGoProWatcher(mockMqtt, { pollIntervalMs: 1000, dest: "/mnt/footage" });
    await vi.advanceTimersByTimeAsync(1000);

    // Write a stage event JSON line to the child's stdout
    const stageJson = JSON.stringify({ event: "stage", stage: "transfer" });
    mockChild.stdout.write(stageJson + "\n");

    // Allow the readline interface to process the line (microtask)
    await vi.advanceTimersByTimeAsync(10);

    expect(mockMqtt.publish).toHaveBeenCalledWith(
      "lemons/gopro/dump/status",
      "transferring",
      expect.objectContaining({ retain: true }),
    );
    expect(mockMqtt.publish).toHaveBeenCalledWith(
      "lemons/gopro/dump/progress",
      stageJson,
      expect.objectContaining({ retain: false }),
    );
  });

  it("publishes result with retain on stage_done events", async () => {
    mockReaddir.mockImplementation(async (dir) => {
      if (String(dir) === "/media") return ["GOPRO"] as any;
      return [] as any;
    });
    mockAccess.mockResolvedValue(undefined);

    const mockChild = makeMockChild();
    mockSpawn.mockReturnValue(mockChild);

    startGoProWatcher(mockMqtt, { pollIntervalMs: 1000, dest: "/mnt/footage" });
    await vi.advanceTimersByTimeAsync(1000);

    const doneJson = JSON.stringify({ event: "stage_done", stage: "transfer", files: 5 });
    mockChild.stdout.write(doneJson + "\n");
    await vi.advanceTimersByTimeAsync(10);

    expect(mockMqtt.publish).toHaveBeenCalledWith(
      "lemons/gopro/dump/result",
      doneJson,
      expect.objectContaining({ retain: true }),
    );
  });

  it("publishes done status and alert on successful exit", async () => {
    mockReaddir.mockImplementation(async (dir) => {
      if (String(dir) === "/media") return ["GOPRO"] as any;
      return [] as any;
    });
    mockAccess.mockResolvedValue(undefined);

    const mockChild = makeMockChild();
    mockSpawn.mockReturnValue(mockChild);

    startGoProWatcher(mockMqtt, { pollIntervalMs: 1000, dest: "/mnt/footage" });
    await vi.advanceTimersByTimeAsync(1000);

    mockChild.emit("close", 0);

    expect(mockMqtt.publish).toHaveBeenCalledWith(
      "lemons/gopro/dump/status",
      "done",
      expect.objectContaining({ retain: true }),
    );
    expect(mockMqtt.publish).toHaveBeenCalledWith(
      "lemons/alert/tx",
      expect.stringContaining("GoPro dump complete"),
      expect.any(Object),
    );
  });

  it("publishes error status and alert on failed exit", async () => {
    mockReaddir.mockImplementation(async (dir) => {
      if (String(dir) === "/media") return ["GOPRO"] as any;
      return [] as any;
    });
    mockAccess.mockResolvedValue(undefined);

    const mockChild = makeMockChild();
    mockSpawn.mockReturnValue(mockChild);

    startGoProWatcher(mockMqtt, { pollIntervalMs: 1000, dest: "/mnt/footage" });
    await vi.advanceTimersByTimeAsync(1000);

    mockChild.stderr.write("disk full");
    mockChild.emit("close", 1);

    expect(mockMqtt.publish).toHaveBeenCalledWith(
      "lemons/gopro/dump/status",
      "error",
      expect.objectContaining({ retain: true }),
    );
    expect(mockMqtt.publish).toHaveBeenCalledWith(
      "lemons/gopro/dump/result",
      expect.stringContaining("disk full"),
      expect.objectContaining({ retain: true }),
    );
    expect(mockMqtt.publish).toHaveBeenCalledWith(
      "lemons/alert/tx",
      expect.stringContaining("disk full"),
      expect.any(Object),
    );
  });

  it("resets to idle after successful exit timeout", async () => {
    mockReaddir.mockImplementation(async (dir) => {
      if (String(dir) === "/media") return ["GOPRO"] as any;
      return [] as any;
    });
    mockAccess.mockResolvedValue(undefined);

    const mockChild = makeMockChild();
    mockSpawn.mockReturnValue(mockChild);

    startGoProWatcher(mockMqtt, { pollIntervalMs: 1000, dest: "/mnt/footage" });
    await vi.advanceTimersByTimeAsync(1000);

    mockChild.emit("close", 0);
    // State stays "running" during the 30s cooldown to prevent re-trigger
    expect(_getState()).toBe("running");

    // After 30s cooldown, should reset to idle
    await vi.advanceTimersByTimeAsync(30_000);
    expect(_getState()).toBe("idle");
  });

  it("resets to idle after error exit timeout", async () => {
    mockReaddir.mockImplementation(async (dir) => {
      if (String(dir) === "/media") return ["GOPRO"] as any;
      return [] as any;
    });
    mockAccess.mockResolvedValue(undefined);

    const mockChild = makeMockChild();
    mockSpawn.mockReturnValue(mockChild);

    startGoProWatcher(mockMqtt, { pollIntervalMs: 1000, dest: "/mnt/footage" });
    await vi.advanceTimersByTimeAsync(1000);

    mockChild.emit("close", 1);
    expect(_getState()).toBe("error");

    // After 60s cooldown, should reset to idle
    await vi.advanceTimersByTimeAsync(60_000);
    expect(_getState()).toBe("idle");
  });

  it("stopGoProWatcher kills child process", async () => {
    mockReaddir.mockImplementation(async (dir) => {
      if (String(dir) === "/media") return ["GOPRO"] as any;
      return [] as any;
    });
    mockAccess.mockResolvedValue(undefined);

    const mockChild = makeMockChild();
    mockSpawn.mockReturnValue(mockChild);

    startGoProWatcher(mockMqtt, { pollIntervalMs: 1000, dest: "/mnt/footage" });
    await vi.advanceTimersByTimeAsync(1000);

    stopGoProWatcher();
    expect(mockChild.kill).toHaveBeenCalledWith("SIGTERM");
  });
});
