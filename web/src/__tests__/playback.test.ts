import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { usePlayback, extractValue } from "../hooks/usePlayback";

// ── Global fetch mock ────────────────────────────────────

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

beforeEach(() => {
  vi.clearAllMocks();
});

// ── extractValue (pure unit tests) ───────────────────────

describe("extractValue", () => {
  it("handles { value: number } objects", () => {
    expect(extractValue({ value: 3500 })).toEqual({
      value: 3500,
      raw: "3500",
    });
  });

  it("handles legacy string format", () => {
    expect(extractValue("3500 revolutions_per_minute")).toEqual({
      value: 3500,
      raw: "3500 revolutions_per_minute",
    });
  });

  it("handles bare numbers", () => {
    expect(extractValue(42)).toEqual({ value: 42, raw: "42" });
  });

  it("returns NaN for unparseable values", () => {
    const result = extractValue("no-number-here");
    expect(result.value).toBeNaN();
  });
});

// ── usePlayback hook tests ───────────────────────────────

describe("usePlayback", () => {
  const SERVER = "http://localhost:3001";

  it("starts in idle state", () => {
    const { result } = renderHook(() => usePlayback(SERVER));

    expect(result.current.state).toBe("idle");
    expect(result.current.sessions).toEqual([]);
    expect(result.current.error).toBeNull();
    expect(result.current.position).toBe(0);
    expect(result.current.currentTime).toBeNull();
  });

  it("loadSessions fetches and stores sessions", async () => {
    const sessions = [
      {
        date: "2025-06-01",
        startTime: "2025-06-01T08:00:00Z",
        endTime: "2025-06-01T09:30:00Z",
        sampleCount: 1234,
      },
    ];

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ sessions }),
    });

    const { result } = renderHook(() => usePlayback(SERVER));

    await act(async () => {
      await result.current.loadSessions();
    });

    expect(mockFetch).toHaveBeenCalledWith(
      `${SERVER}/api/telemetry/sessions`,
    );
    expect(result.current.sessions).toEqual(sessions);
    expect(result.current.state).toBe("idle");
  });

  it("loadSessions sets error on failure", async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 500 });

    const { result } = renderHook(() => usePlayback(SERVER));

    await act(async () => {
      await result.current.loadSessions();
    });

    expect(result.current.error).toContain("500");
    expect(result.current.state).toBe("idle");
  });

  it("loadSession transitions idle → loading → ready", async () => {
    const rows = [
      {
        metric: "lemons/RPM",
        value: { value: 3500 },
        ts: "2025-06-01T08:00:00Z",
        receivedAt: "2025-06-01T08:00:00.100Z",
      },
    ];

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ rows }),
    });

    const { result } = renderHook(() => usePlayback(SERVER));

    expect(result.current.state).toBe("idle");

    await act(async () => {
      await result.current.loadSession(
        "2025-06-01T08:00:00Z",
        "2025-06-01T10:00:00Z",
      );
    });

    expect(result.current.state).toBe("ready");
    expect(result.current.error).toBeNull();
  });

  it("loadSession stays idle when no rows returned", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ rows: [] }),
    });

    const { result } = renderHook(() => usePlayback(SERVER));

    await act(async () => {
      await result.current.loadSession(
        "2025-06-01T08:00:00Z",
        "2025-06-01T10:00:00Z",
      );
    });

    expect(result.current.state).toBe("idle");
  });

  it("play transitions ready → playing", async () => {
    const rows = [
      {
        metric: "lemons/RPM",
        value: { value: 3500 },
        ts: "2025-06-01T08:00:00Z",
        receivedAt: "2025-06-01T08:00:00.100Z",
      },
      {
        metric: "lemons/RPM",
        value: { value: 3600 },
        ts: "2025-06-01T08:00:01Z",
        receivedAt: "2025-06-01T08:00:01.100Z",
      },
    ];

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ rows }),
    });

    const { result } = renderHook(() => usePlayback(SERVER));

    await act(async () => {
      await result.current.loadSession(
        "2025-06-01T08:00:00Z",
        "2025-06-01T10:00:00Z",
      );
    });

    expect(result.current.state).toBe("ready");

    act(() => {
      result.current.play();
    });

    expect(result.current.state).toBe("playing");
  });

  it("pause transitions playing → paused", async () => {
    const rows = [
      {
        metric: "lemons/RPM",
        value: { value: 3500 },
        ts: "2025-06-01T08:00:00Z",
        receivedAt: "2025-06-01T08:00:00.100Z",
      },
      {
        metric: "lemons/RPM",
        value: { value: 3600 },
        ts: "2025-06-01T08:00:01Z",
        receivedAt: "2025-06-01T08:00:01.100Z",
      },
    ];

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ rows }),
    });

    const { result } = renderHook(() => usePlayback(SERVER));

    await act(async () => {
      await result.current.loadSession(
        "2025-06-01T08:00:00Z",
        "2025-06-01T10:00:00Z",
      );
    });

    act(() => {
      result.current.play();
    });

    act(() => {
      result.current.pause();
    });

    expect(result.current.state).toBe("paused");
  });

  it("stop resets to ready state", async () => {
    const rows = [
      {
        metric: "lemons/RPM",
        value: { value: 3500 },
        ts: "2025-06-01T08:00:00Z",
        receivedAt: "2025-06-01T08:00:00.100Z",
      },
      {
        metric: "lemons/RPM",
        value: { value: 3600 },
        ts: "2025-06-01T08:00:01Z",
        receivedAt: "2025-06-01T08:00:01.100Z",
      },
    ];

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ rows }),
    });

    const { result } = renderHook(() => usePlayback(SERVER));

    await act(async () => {
      await result.current.loadSession(
        "2025-06-01T08:00:00Z",
        "2025-06-01T10:00:00Z",
      );
    });

    act(() => {
      result.current.play();
    });

    act(() => {
      result.current.stop();
    });

    expect(result.current.state).toBe("ready");
    expect(result.current.position).toBe(0);
    expect(result.current.currentTime).toBeNull();
  });

  it("seek updates position", async () => {
    const rows = [
      {
        metric: "lemons/RPM",
        value: { value: 3500 },
        ts: "2025-06-01T08:00:00Z",
        receivedAt: "2025-06-01T08:00:00.100Z",
      },
      {
        metric: "lemons/RPM",
        value: { value: 3600 },
        ts: "2025-06-01T08:01:00Z",
        receivedAt: "2025-06-01T08:01:00.100Z",
      },
      {
        metric: "lemons/RPM",
        value: { value: 3700 },
        ts: "2025-06-01T08:02:00Z",
        receivedAt: "2025-06-01T08:02:00.100Z",
      },
    ];

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ rows }),
    });

    const { result } = renderHook(() => usePlayback(SERVER));

    await act(async () => {
      await result.current.loadSession(
        "2025-06-01T08:00:00Z",
        "2025-06-01T10:00:00Z",
      );
    });

    act(() => {
      result.current.seek(0.5);
    });

    // With 3 rows, seeking to 0.5 → index 1 → position = 1/2 = 0.5
    expect(result.current.position).toBe(0.5);
    expect(result.current.currentTime).toBe("2025-06-01T08:01:00Z");
  });
});
