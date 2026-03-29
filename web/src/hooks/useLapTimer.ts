import { useState, useRef, useCallback, useEffect } from "react";
import type { GpsData } from "../types/telemetry";
import type { GpsCoord, FinishLine, Lap, LapTimerState, LapGpsTracePoint } from "../types/lap";

/** Minimum time between crossing detections (ms) to prevent GPS noise triggers */
const MIN_LAP_MS = 10_000;

/** Timer update interval (ms) */
const TIMER_TICK_MS = 100;

/**
 * 2D cross-product of vectors (b-a) and (c-a).
 * Positive = counter-clockwise, Negative = clockwise, 0 = collinear.
 */
function cross(a: GpsCoord, b: GpsCoord, c: GpsCoord): number {
  return (b.lat - a.lat) * (c.lng - a.lng) - (b.lng - a.lng) * (c.lat - a.lat);
}

/**
 * Check if value is on the segment [min, max] (inclusive).
 */
function onSegment(a: GpsCoord, b: GpsCoord, c: GpsCoord): boolean {
  return (
    Math.min(a.lat, b.lat) <= c.lat &&
    c.lat <= Math.max(a.lat, b.lat) &&
    Math.min(a.lng, b.lng) <= c.lng &&
    c.lng <= Math.max(a.lng, b.lng)
  );
}

/**
 * Determine whether line segment (a1→a2) intersects segment (b1→b2)
 * using the standard cross-product orientation test.
 *
 * Exported for direct testing.
 */
export function segmentsIntersect(
  a1: GpsCoord,
  a2: GpsCoord,
  b1: GpsCoord,
  b2: GpsCoord,
): boolean {
  const d1 = cross(b1, b2, a1);
  const d2 = cross(b1, b2, a2);
  const d3 = cross(a1, a2, b1);
  const d4 = cross(a1, a2, b2);

  // Standard case: segments straddle each other
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) &&
      ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }

  // Collinear/endpoint cases
  if (d1 === 0 && onSegment(b1, b2, a1)) return true;
  if (d2 === 0 && onSegment(b1, b2, a2)) return true;
  if (d3 === 0 && onSegment(a1, a2, b1)) return true;
  if (d4 === 0 && onSegment(a1, a2, b2)) return true;

  return false;
}

/**
 * Core lap-timer hook.
 *
 * Tracks GPS position updates and detects crossings of a finish-line
 * segment using 2D line-segment intersection. Maintains lap history,
 * best lap, and current-lap elapsed time.
 */
export function useLapTimer(
  gps: GpsData,
  finishLine: FinishLine | null,
  onLapComplete?: (lap: Lap) => void,
) {
  const [active, setActive] = useState(false);
  const [currentLapNumber, setCurrentLapNumber] = useState(0);
  const [currentLapTime, setCurrentLapTime] = useState(0);
  const [bestLapTime, setBestLapTime] = useState<number | null>(null);
  const [lastDelta, setLastDelta] = useState<number | null>(null);
  const [laps, setLaps] = useState<Lap[]>([]);

  const prevPosRef = useRef<GpsCoord | null>(null);
  const lapStartRef = useRef<number>(0);
  const lastCrossingRef = useRef<number>(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const traceRef = useRef<LapGpsTracePoint[]>([]);
  const onLapCompleteRef = useRef(onLapComplete);
  onLapCompleteRef.current = onLapComplete;

  // Tick the current lap timer display
  useEffect(() => {
    if (active && currentLapNumber > 0) {
      timerRef.current = setInterval(() => {
        setCurrentLapTime(Date.now() - lapStartRef.current);
      }, TIMER_TICK_MS);
    } else {
      if (timerRef.current !== null) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (!active) {
        // don't reset currentLapTime here; only on explicit reset
      }
    }
    return () => {
      if (timerRef.current !== null) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [active, currentLapNumber]);

  // Detect finish-line crossings on GPS updates
  useEffect(() => {
    if (!active || finishLine === null) return;
    if (gps.latitude === null || gps.longitude === null) return;

    const cur: GpsCoord = { lat: gps.latitude, lng: gps.longitude };
    const prev = prevPosRef.current;
    prevPosRef.current = cur;

    // Buffer GPS trace point while a lap is in progress
    if (currentLapNumber > 0) {
      traceRef.current.push({
        lat: gps.latitude,
        lng: gps.longitude,
        alt: gps.altitude ?? null,
        speed: gps.speed ?? null,
        ts: Date.now(),
      });
    }

    if (prev === null) return;

    const crossed = segmentsIntersect(prev, cur, finishLine.p1, finishLine.p2);
    if (!crossed) return;

    const now = Date.now();

    // Debounce: ignore crossings within MIN_LAP_MS of the last one
    if (now - lastCrossingRef.current < MIN_LAP_MS) return;
    lastCrossingRef.current = now;

    if (currentLapNumber === 0) {
      // First crossing — start timing
      lapStartRef.current = now;
      setCurrentLapNumber(1);
      setCurrentLapTime(0);
      traceRef.current = [];
    } else {
      // Completed a lap
      const duration = now - lapStartRef.current;
      const newBest =
        bestLapTime === null ? duration : Math.min(bestLapTime, duration);
      const delta = bestLapTime === null ? null : duration - bestLapTime;

      const lap: Lap = {
        number: currentLapNumber,
        duration,
        startTime: lapStartRef.current,
        endTime: now,
        delta,
        gpsTrace: traceRef.current.length > 0 ? [...traceRef.current] : undefined,
      };

      setLaps((prev) => [...prev, lap]);
      setBestLapTime(newBest);
      setLastDelta(delta);
      setCurrentLapNumber((n) => n + 1);
      lapStartRef.current = now;
      setCurrentLapTime(0);
      traceRef.current = [];

      // Notify caller of completed lap (for persistence)
      onLapCompleteRef.current?.(lap);
    }
  }, [gps, active, finishLine, currentLapNumber, bestLapTime]);

  const reset = useCallback(() => {
    setCurrentLapNumber(0);
    setCurrentLapTime(0);
    setBestLapTime(null);
    setLastDelta(null);
    setLaps([]);
    prevPosRef.current = null;
    lapStartRef.current = 0;
    lastCrossingRef.current = 0;
    traceRef.current = [];
  }, []);

  const state: LapTimerState = {
    active,
    currentLapNumber,
    currentLapTime,
    bestLapTime,
    lastDelta,
    laps,
  };

  return {
    ...state,
    reset,
    setActive,
  };
}
