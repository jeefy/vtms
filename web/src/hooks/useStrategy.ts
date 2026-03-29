import { useState, useRef, useCallback, useEffect } from "react";
import type { TelemetryValue } from "../types/telemetry";
import type { GpsData } from "../types/telemetry";
import type { Lap } from "../types/lap";
import type {
  StrategyConfig,
  StrategyState,
  FuelState,
  FuelReading,
  Stint,
  PitStop,
  PitWindowAnalysis,
  DataSource,
} from "../types/strategy";
import {
  computeFuelConsumptionRate,
  computeLapsRemaining,
  computeDegradation,
  simulatePitWindows,
  analyzePitWindow,
} from "../lib/strategy-engine";

const API = import.meta.env.VITE_GOPRO_API_URL ?? "";

/** Default strategy config */
const DEFAULT_CONFIG: StrategyConfig = {
  raceDurationMs: 8 * 3600 * 1000, // 8 hours (Lemons)
  raceStartTime: null,
  tankCapacityGal: 12,
  pitCostMs: 5 * 60 * 1000, // 5 minutes
  pitSpeedThreshold: 2.2, // m/s (~5 mph)
  pitDetectDurationMs: 30_000, // 30 seconds
  fuelTopic: "FUEL_LEVEL",
  fuelStaleLaps: 3,
};

const EMPTY_FUEL: FuelState = {
  currentLevel: 0,
  consumptionPerLap: 0,
  lapsRemaining: Infinity,
  source: "manual",
  readings: [],
};

const EMPTY_PIT_WINDOW: PitWindowAnalysis = {
  status: "green",
  optimalWindow: null,
  recommendation: "Waiting for data...",
  timeToWindowMs: null,
  simResults: [],
};

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function useStrategy(
  metrics: Map<string, TelemetryValue>,
  gps: GpsData,
  laps: Lap[],
  sessionId: number | null,
  activeDriverId: number | null,
  activeDriverName: string | null,
) {
  const [config, setConfig] = useState<StrategyConfig>(DEFAULT_CONFIG);
  const [active, setActive] = useState(false);
  const [stints, setStints] = useState<Stint[]>([]);
  const [pitStops, setPitStops] = useState<PitStop[]>([]);
  const [fuelReadings, setFuelReadings] = useState<FuelReading[]>([]);
  const [manualFuel, setManualFuel] = useState<number | null>(null);
  const [inPits, setInPits] = useState(false);
  const [pitWindow, setPitWindow] = useState<PitWindowAnalysis>(EMPTY_PIT_WINDOW);

  const lastLapCountRef = useRef(0);
  const pitDetectStartRef = useRef<number | null>(null);
  const lastFuelLapRef = useRef(0);
  const tpsHistoryRef = useRef<number[]>([]);

  // ── Fuel tracking from live telemetry ──
  useEffect(() => {
    if (!active) return;
    const fuelTv = metrics.get(config.fuelTopic);
    if (!fuelTv || isNaN(fuelTv.value)) return;

    const currentLap = laps.length > 0 ? laps[laps.length - 1].number : null;
    // Only record one reading per lap to avoid noise
    if (currentLap !== null && currentLap !== lastFuelLapRef.current) {
      lastFuelLapRef.current = currentLap;
      const reading: FuelReading = {
        gallons: fuelTv.value,
        timestamp: Date.now(),
        source: "live",
        lapNumber: currentLap,
      };
      setFuelReadings((prev) => [...prev, reading]);
    }
  }, [active, metrics, laps, config.fuelTopic]);

  // ── Track TPS for degradation model ──
  useEffect(() => {
    if (!active) return;
    const tps = metrics.get("TPS");
    if (!tps || isNaN(tps.value)) return;
    // Record average TPS once per lap (approximation: just grab latest at lap boundary)
    const currentLap = laps.length;
    if (currentLap > 0 && tpsHistoryRef.current.length < currentLap) {
      tpsHistoryRef.current.push(tps.value);
    }
  }, [active, metrics, laps]);

  // ── Pit detection via GPS speed ──
  useEffect(() => {
    if (!active) return;
    if (gps.speed === null) return;

    const isSlow = gps.speed < config.pitSpeedThreshold;
    const now = Date.now();

    if (isSlow) {
      if (pitDetectStartRef.current === null) {
        pitDetectStartRef.current = now;
      } else if (now - pitDetectStartRef.current >= config.pitDetectDurationMs && !inPits) {
        // Entered pits
        setInPits(true);
        const pitStop: PitStop = {
          id: generateId(),
          inTime: pitDetectStartRef.current,
          outTime: null,
          durationMs: null,
          fuelAdded: null,
          tiresChanged: false,
          nextDriverId: null,
        };
        setPitStops((prev) => [...prev, pitStop]);

        // End current stint
        setStints((prev) => {
          if (prev.length === 0) return prev;
          const last = prev[prev.length - 1];
          if (last.endTime !== null) return prev;
          return [
            ...prev.slice(0, -1),
            { ...last, endTime: now, endFuel: fuelReadings.length > 0 ? fuelReadings[fuelReadings.length - 1].gallons : null },
          ];
        });
      }
    } else {
      if (inPits) {
        // Exited pits
        setInPits(false);
        setPitStops((prev) => {
          if (prev.length === 0) return prev;
          const last = prev[prev.length - 1];
          if (last.outTime !== null) return prev;
          return [
            ...prev.slice(0, -1),
            { ...last, outTime: now, durationMs: now - last.inTime },
          ];
        });

        // Start new stint
        const currentFuel = fuelReadings.length > 0
          ? fuelReadings[fuelReadings.length - 1].gallons
          : 0;
        const newStint: Stint = {
          id: generateId(),
          number: stints.length + 1,
          driverId: activeDriverId,
          driverName: activeDriverName,
          laps: [],
          lapDurations: [],
          startTime: now,
          endTime: null,
          startFuel: manualFuel ?? currentFuel,
          endFuel: null,
          degradation: null,
        };
        setStints((prev) => [...prev, newStint]);
        // Reset TPS history for new stint
        tpsHistoryRef.current = [];
        // Reset fuel readings for new stint (keep last reading as baseline)
        setFuelReadings((prev) => prev.length > 0 ? [prev[prev.length - 1]] : []);
        setManualFuel(null);
      }
      pitDetectStartRef.current = null;
    }
  }, [active, gps, config, inPits, stints, fuelReadings, activeDriverId, activeDriverName, manualFuel]);

  // ── Lap completion handler — update current stint + run simulation ──
  useEffect(() => {
    if (!active || laps.length === 0) return;
    if (laps.length === lastLapCountRef.current) return;
    lastLapCountRef.current = laps.length;

    const latestLap = laps[laps.length - 1];

    setStints((prev) => {
      if (prev.length === 0) {
        // Auto-create first stint on first lap
        const newStint: Stint = {
          id: generateId(),
          number: 1,
          driverId: activeDriverId,
          driverName: activeDriverName,
          laps: [latestLap.number],
          lapDurations: [latestLap.duration],
          startTime: latestLap.startTime,
          endTime: null,
          startFuel: fuelReadings.length > 0 ? fuelReadings[0].gallons : 0,
          endFuel: null,
          degradation: null,
        };
        return [newStint];
      }

      const last = prev[prev.length - 1];
      if (last.endTime !== null) return prev; // stint already ended

      const updatedLaps = [...last.laps, latestLap.number];
      const updatedDurations = [...last.lapDurations, latestLap.duration];

      // Recompute degradation
      const tpsSlice = tpsHistoryRef.current.slice(0, updatedDurations.length);
      const degradation = computeDegradation(updatedDurations, tpsSlice);

      return [
        ...prev.slice(0, -1),
        { ...last, laps: updatedLaps, lapDurations: updatedDurations, degradation },
      ];
    });

    // Recompute pit window simulation
    const consumptionRate = computeFuelConsumptionRate(fuelReadings);
    const currentFuel = fuelReadings.length > 0
      ? fuelReadings[fuelReadings.length - 1].gallons
      : (manualFuel ?? 0);
    const lapsRemaining = computeLapsRemaining(currentFuel, consumptionRate);

    const avgLapMs = laps.length > 1
      ? laps.slice(1).reduce((sum, l) => sum + l.duration, 0) / (laps.length - 1)
      : laps[0].duration;

    const raceRemainingMs = config.raceStartTime
      ? config.raceDurationMs - (Date.now() - config.raceStartTime)
      : config.raceDurationMs;

    // Get current stint's degradation
    const currentDeg = stints.length > 0
      ? stints[stints.length - 1].degradation
      : null;

    const simResults = simulatePitWindows({
      currentLap: latestLap.number,
      raceRemainingMs,
      avgLapMs,
      fuelLevel: currentFuel,
      consumptionPerLap: consumptionRate,
      degradation: currentDeg,
      config,
    });

    const analysis = analyzePitWindow(simResults, latestLap.number, lapsRemaining);
    setPitWindow(analysis);
  }, [active, laps, fuelReadings, manualFuel, config, stints, activeDriverId, activeDriverName]);

  // ── Persistence: save stints and pit stops to server ──
  const persistStint = useCallback(async (stint: Stint) => {
    if (!sessionId) return;
    try {
      await fetch(`${API}/api/sessions/${sessionId}/stints`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stintNumber: stint.number,
          driverId: stint.driverId,
          startTime: new Date(stint.startTime).toISOString(),
          endTime: stint.endTime ? new Date(stint.endTime).toISOString() : null,
          startLap: stint.laps.length > 0 ? stint.laps[0] : null,
          endLap: stint.laps.length > 0 ? stint.laps[stint.laps.length - 1] : null,
          startFuel: stint.startFuel,
          endFuel: stint.endFuel,
          degradationSlope: stint.degradation?.slopeMs ?? null,
          degradationRSquared: stint.degradation?.rSquared ?? null,
          degradationBaseline: stint.degradation?.baselineLapMs ?? null,
        }),
      });
    } catch (err) {
      console.error("[strategy] Failed to persist stint:", err);
    }
  }, [sessionId]);

  const persistPitStop = useCallback(async (pit: PitStop) => {
    if (!sessionId) return;
    try {
      await fetch(`${API}/api/sessions/${sessionId}/pitstops`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inTime: new Date(pit.inTime).toISOString(),
          outTime: pit.outTime ? new Date(pit.outTime).toISOString() : null,
          durationMs: pit.durationMs,
          fuelAdded: pit.fuelAdded,
          tiresChanged: pit.tiresChanged,
          nextDriverId: pit.nextDriverId,
        }),
      });
    } catch (err) {
      console.error("[strategy] Failed to persist pit stop:", err);
    }
  }, [sessionId]);

  // Auto-persist on stint/pit changes
  useEffect(() => {
    if (!sessionId || stints.length === 0) return;
    const latest = stints[stints.length - 1];
    persistStint(latest);
  }, [stints, sessionId, persistStint]);

  useEffect(() => {
    if (!sessionId || pitStops.length === 0) return;
    const latest = pitStops[pitStops.length - 1];
    persistPitStop(latest);
  }, [pitStops, sessionId, persistPitStop]);

  // ── Manual fuel entry ──
  const addManualFuel = useCallback((gallons: number) => {
    setManualFuel(gallons);
    const currentLap = laps.length > 0 ? laps[laps.length - 1].number : null;
    const reading: FuelReading = {
      gallons,
      timestamp: Date.now(),
      source: "manual",
      lapNumber: currentLap,
    };
    setFuelReadings((prev) => [...prev, reading]);
  }, [laps]);

  // ── Update config ──
  const updateConfig = useCallback((patch: Partial<StrategyConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  // ── Start race (sets raceStartTime) ──
  const startRace = useCallback(() => {
    setConfig((prev) => ({ ...prev, raceStartTime: Date.now() }));
    setActive(true);
    // Create initial stint
    const newStint: Stint = {
      id: generateId(),
      number: 1,
      driverId: activeDriverId,
      driverName: activeDriverName,
      laps: [],
      lapDurations: [],
      startTime: Date.now(),
      endTime: null,
      startFuel: manualFuel ?? 0,
      endFuel: null,
      degradation: null,
    };
    setStints([newStint]);
    setPitStops([]);
    setFuelReadings([]);
    tpsHistoryRef.current = [];
    lastLapCountRef.current = 0;
  }, [activeDriverId, activeDriverName, manualFuel]);

  // ── Reset ──
  const reset = useCallback(() => {
    setActive(false);
    setStints([]);
    setPitStops([]);
    setFuelReadings([]);
    setManualFuel(null);
    setInPits(false);
    setPitWindow(EMPTY_PIT_WINDOW);
    pitDetectStartRef.current = null;
    tpsHistoryRef.current = [];
    lastLapCountRef.current = 0;
    lastFuelLapRef.current = 0;
    setConfig((prev) => ({ ...prev, raceStartTime: null }));
  }, []);

  // ── Compute fuel state ──
  const consumptionRate = computeFuelConsumptionRate(fuelReadings);
  const latestFuelReading = fuelReadings.length > 0 ? fuelReadings[fuelReadings.length - 1] : null;
  const currentFuelLevel = manualFuel ?? (latestFuelReading?.gallons ?? 0);
  const fuelSource: DataSource = manualFuel !== null
    ? "manual"
    : (latestFuelReading?.source ?? "manual");

  const fuel: FuelState = {
    currentLevel: currentFuelLevel,
    consumptionPerLap: consumptionRate,
    lapsRemaining: computeLapsRemaining(currentFuelLevel, consumptionRate),
    source: fuelSource,
    readings: fuelReadings,
  };

  const raceElapsedMs = config.raceStartTime ? Date.now() - config.raceStartTime : 0;
  const raceRemainingMs = config.raceStartTime
    ? Math.max(0, config.raceDurationMs - raceElapsedMs)
    : config.raceDurationMs;

  const currentStint = stints.length > 0 && stints[stints.length - 1].endTime === null
    ? stints[stints.length - 1]
    : null;

  const state: StrategyState = {
    config,
    fuel,
    stints,
    currentStint,
    pitStops,
    inPits,
    pitWindow,
    raceElapsedMs,
    raceRemainingMs,
    active,
  };

  // Suppress unused variable warnings for constants used in type definitions
  void EMPTY_FUEL;

  return {
    ...state,
    startRace,
    reset,
    addManualFuel,
    updateConfig,
    setActive,
  };
}
