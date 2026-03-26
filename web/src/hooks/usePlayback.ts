import { useState, useRef, useCallback, useEffect } from "react";
import type {
  TelemetrySession,
  TelemetryRow,
  PlaybackState,
} from "../types/playback";

/** Parsed metric value at a playback position */
export interface PlaybackMetric {
  value: number;
  raw: string;
}

/**
 * Extract a numeric value from a telemetry row's JSONB value column.
 *
 * The `value` column may be:
 *  - `{ value: 3500 }` (object with `value` key)
 *  - `"3500 revolutions_per_minute"` (legacy string)
 *  - a bare number
 */
export function extractValue(v: unknown): { value: number; raw: string } {
  if (typeof v === "object" && v !== null && "value" in v) {
    const obj = v as Record<string, unknown>;
    const num =
      typeof obj.value === "number"
        ? obj.value
        : parseFloat(String(obj.value));
    return { value: num, raw: String(obj.value) };
  }
  if (typeof v === "string") {
    const match = v.match(/^-?[\d.]+/);
    return { value: match ? parseFloat(match[0]) : NaN, raw: v };
  }
  if (typeof v === "number") {
    return { value: v, raw: String(v) };
  }
  return { value: NaN, raw: String(v) };
}

export function usePlayback(serverUrl: string) {
  const [sessions, setSessions] = useState<TelemetrySession[]>([]);
  const [state, setState] = useState<PlaybackState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [position, setPosition] = useState(0);
  const [currentTime, setCurrentTime] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<Map<string, PlaybackMetric>>(
    () => new Map(),
  );

  // Store loaded rows in a ref — don't put 50k rows in React state
  const rowsRef = useRef<TelemetryRow[]>([]);
  const indexRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const speedRef = useRef(1);
  const lastFrameRef = useRef(0);
  // Timestamps from the loaded data (ms since epoch for each row)
  const timestampsRef = useRef<number[]>([]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  /** Build a timestamp (ms) from a TelemetryRow, preferring ts then receivedAt */
  const rowTimestamp = useCallback((row: TelemetryRow): number => {
    if (row.ts) return new Date(row.ts).getTime();
    return new Date(row.receivedAt).getTime();
  }, []);

  /** Update metrics map from the current index range */
  const applyRow = useCallback(
    (idx: number) => {
      const rows = rowsRef.current;
      if (idx < 0 || idx >= rows.length) return;
      const row = rows[idx];
      const { value, raw } = extractValue(row.value);
      setMetrics((prev) => {
        const next = new Map(prev);
        next.set(row.metric, { value, raw });
        return next;
      });
      setCurrentTime(row.ts ?? row.receivedAt);
      setPosition(rows.length <= 1 ? 0 : idx / (rows.length - 1));
    },
    [],
  );

  /** RAF-based playback loop */
  const tick = useCallback(
    (now: number) => {
      const rows = rowsRef.current;
      const timestamps = timestampsRef.current;
      if (rows.length === 0) return;

      const elapsed = (now - lastFrameRef.current) * speedRef.current;
      lastFrameRef.current = now;

      const idx = indexRef.current;
      if (idx >= rows.length - 1) {
        setState("paused");
        return;
      }

      // How far (in ms of telemetry time) do we need to advance?
      const currentTs = timestamps[idx];
      const targetTs = currentTs + elapsed;

      // Advance index until we pass targetTs
      let nextIdx = idx;
      while (nextIdx < rows.length - 1 && timestamps[nextIdx + 1] <= targetTs) {
        nextIdx++;
      }

      if (nextIdx !== idx) {
        // Apply all intermediate rows' metrics (last-writer-wins per metric)
        const batch = new Map<string, PlaybackMetric>();
        for (let i = idx + 1; i <= nextIdx; i++) {
          const r = rows[i];
          const { value, raw } = extractValue(r.value);
          batch.set(r.metric, { value, raw });
        }
        setMetrics((prev) => {
          const next = new Map(prev);
          for (const [k, v] of batch) {
            next.set(k, v);
          }
          return next;
        });
        indexRef.current = nextIdx;
        setCurrentTime(rows[nextIdx].ts ?? rows[nextIdx].receivedAt);
        setPosition(
          rows.length <= 1 ? 0 : nextIdx / (rows.length - 1),
        );
      }

      rafRef.current = requestAnimationFrame(tick);
    },
    [],
  );

  // ── Public API ──────────────────────────────────────

  const loadSessions = useCallback(async () => {
    try {
      setState("loading");
      setError(null);
      const resp = await fetch(`${serverUrl}/api/telemetry/sessions`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = (await resp.json()) as { sessions: TelemetrySession[] };
      setSessions(data.sessions);
      setState("idle");
    } catch (err) {
      setError(String(err));
      setState("idle");
    }
  }, [serverUrl]);

  const loadSession = useCallback(
    async (start: string, end: string, metricsFilter?: string[]) => {
      try {
        setState("loading");
        setError(null);
        setMetrics(new Map());
        setPosition(0);
        setCurrentTime(null);
        indexRef.current = 0;

        const params = new URLSearchParams({ start, end, limit: "50000" });
        if (metricsFilter && metricsFilter.length > 0) {
          params.set("metrics", metricsFilter.join(","));
        }

        const resp = await fetch(
          `${serverUrl}/api/telemetry/query?${params.toString()}`,
        );
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const data = (await resp.json()) as { rows: TelemetryRow[] };

        rowsRef.current = data.rows;
        timestampsRef.current = data.rows.map((r) => rowTimestamp(r));
        setState(data.rows.length > 0 ? "ready" : "idle");
      } catch (err) {
        setError(String(err));
        setState("idle");
      }
    },
    [serverUrl, rowTimestamp],
  );

  const play = useCallback(
    (speed?: number) => {
      if (speed !== undefined) speedRef.current = speed;
      if (rowsRef.current.length === 0) return;

      // If at end, restart from beginning
      if (indexRef.current >= rowsRef.current.length - 1) {
        indexRef.current = 0;
        applyRow(0);
      }

      setState("playing");
      lastFrameRef.current = performance.now();
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(tick);
    },
    [tick, applyRow],
  );

  const pause = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setState("paused");
  }, []);

  const stop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    indexRef.current = 0;
    setPosition(0);
    setCurrentTime(null);
    setMetrics(new Map());
    setState("ready");
  }, []);

  const seek = useCallback(
    (pos: number) => {
      const rows = rowsRef.current;
      if (rows.length === 0) return;
      const clamped = Math.max(0, Math.min(1, pos));
      const idx = Math.round(clamped * (rows.length - 1));
      indexRef.current = idx;
      applyRow(idx);
    },
    [applyRow],
  );

  return {
    sessions,
    state,
    error,
    position,
    currentTime,
    metrics,
    loadSessions,
    loadSession,
    play,
    pause,
    stop,
    seek,
  };
}
