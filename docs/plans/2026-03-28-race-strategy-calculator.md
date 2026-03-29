# Race Strategy Calculator Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a client-side race strategy calculator that tracks fuel consumption, driver stints, tire degradation, auto-detects pit stops via GPS, and runs lightweight pit window simulations — all persisted to the session in PostgreSQL.

**Architecture:** Client-side strategy engine following the existing `lib/alert-engine.ts` + `useAlerts` pattern. Pure computation functions in `lib/strategy-engine.ts`, a `useStrategy` React hook wiring telemetry/GPS/laps into the engine, a `StrategyPanel` bottom-panel component, and server-side CRUD endpoints for stint/pit-stop persistence within sessions.

**Tech Stack:** TypeScript, React 19, Vitest, Express, PostgreSQL, MQTT (live fuel topic)

---

## Design Decisions (from brainstorming)

- **Fuel source:** Live `FUEL_LEVEL` MQTT topic (OBD-II), with manual fallback
- **Fuel unit:** Gallons (US)
- **Degradation model:** Lap time linear regression + TPS (throttle position) compensation signal
- **Race format:** Timed races (fixed duration, optimize total laps)
- **Pit detection:** Auto-detect via GPS speed < threshold for sustained duration
- **Driver stints:** Tracked per-driver, tied to active driver from `useDrivers`
- **UI:** Bottom panel in existing Layout (alongside alerts, lap timer, etc.)
- **Persistence:** Stints and pit stops saved to PostgreSQL as part of the session
- **Pit window simulation:** Pure-function simulator projecting scenarios forward from current state

---

## Task 1: Strategy Types (`web/src/types/strategy.ts`)

**Files:**
- Create: `web/src/types/strategy.ts`

**Step 1: Create the strategy type definitions**

```typescript
// web/src/types/strategy.ts

/** Pit window urgency state machine */
export type PitWindowStatus = "green" | "yellow" | "red";

/** Data confidence label for each calculation */
export type DataSource = "live" | "manual" | "extrapolated";

/** A single fuel reading (from live telemetry or manual entry) */
export interface FuelReading {
  /** Fuel level in gallons */
  gallons: number;
  /** When this reading was taken */
  timestamp: number;
  /** Where this reading came from */
  source: DataSource;
  /** Which lap this corresponds to (null if between laps) */
  lapNumber: number | null;
}

/** Fuel state computed from readings */
export interface FuelState {
  /** Current fuel level in gallons */
  currentLevel: number;
  /** Consumption rate in gallons per lap */
  consumptionPerLap: number;
  /** Estimated laps remaining on current fuel */
  lapsRemaining: number;
  /** Source of the current level data */
  source: DataSource;
  /** All fuel readings in this stint */
  readings: FuelReading[];
}

/** Tire/lap degradation model for a stint */
export interface DegradationModel {
  /** Slope of lap time regression (ms per lap — positive means getting slower) */
  slopeMs: number;
  /** R² of the regression (0-1, higher = more confident) */
  rSquared: number;
  /** Baseline lap time at stint start (intercept, ms) */
  baselineLapMs: number;
  /** Average TPS trend: positive means driver compensating (more throttle for same speed) */
  tpsTrend: number;
  /** Number of laps in the regression sample */
  sampleSize: number;
}

/** A completed or in-progress driver stint */
export interface Stint {
  /** Unique stint ID (for persistence) */
  id: string;
  /** Which stint in the session (1-indexed) */
  number: number;
  /** Driver ID (from drivers table) */
  driverId: number | null;
  /** Driver name (denormalized for display) */
  driverName: string | null;
  /** Lap numbers in this stint (e.g. [15, 16, 17, ...]) */
  laps: number[];
  /** Lap durations in this stint (parallel to laps array, ms) */
  lapDurations: number[];
  /** Start timestamp */
  startTime: number;
  /** End timestamp (null if in progress) */
  endTime: number | null;
  /** Fuel state at start of stint */
  startFuel: number;
  /** Fuel state at end of stint (null if in progress) */
  endFuel: number | null;
  /** Degradation model computed from this stint's laps */
  degradation: DegradationModel | null;
}

/** A detected or manually-recorded pit stop */
export interface PitStop {
  /** Unique ID */
  id: string;
  /** Pit-in timestamp */
  inTime: number;
  /** Pit-out timestamp (null if still in pits) */
  outTime: number | null;
  /** Duration in ms (null if still in pits) */
  durationMs: number | null;
  /** Fuel added during stop (gallons, null if unknown) */
  fuelAdded: number | null;
  /** Whether tires were changed */
  tiresChanged: boolean;
  /** Driver ID after pit stop (for driver changes) */
  nextDriverId: number | null;
}

/** Configuration for the strategy engine */
export interface StrategyConfig {
  /** Total race duration in ms */
  raceDurationMs: number;
  /** Race start timestamp */
  raceStartTime: number | null;
  /** Tank capacity in gallons */
  tankCapacityGal: number;
  /** Estimated pit stop cost in ms (stationary + pit lane transit) */
  pitCostMs: number;
  /** GPS speed threshold for pit detection (m/s) */
  pitSpeedThreshold: number;
  /** Duration speed must be below threshold to trigger pit detection (ms) */
  pitDetectDurationMs: number;
  /** MQTT topic suffix for fuel level (e.g. "FUEL_LEVEL") */
  fuelTopic: string;
  /** How many laps without a fuel update before falling back to manual (0 = never) */
  fuelStaleLaps: number;
}

/** Result of a single pit-window simulation scenario */
export interface SimResult {
  /** "Pit at this lap" scenario */
  pitAtLap: number;
  /** Projected total laps completed by race end */
  projectedTotalLaps: number;
  /** Fuel remaining at pit time (gallons) */
  fuelAtPit: number;
  /** Total time spent in pits for remainder of race (ms) */
  totalPitTimeMs: number;
  /** Whether fuel runs out before the pit lap */
  fuelShortfall: boolean;
}

/** Complete pit window analysis */
export interface PitWindowAnalysis {
  /** Current pit window status */
  status: PitWindowStatus;
  /** Optimal pit lap range [earliest, latest] */
  optimalWindow: [number, number] | null;
  /** Human-readable recommendation */
  recommendation: string;
  /** Time until optimal window opens (ms, null if already open or no data) */
  timeToWindowMs: number | null;
  /** All simulation results */
  simResults: SimResult[];
}

/** Full strategy state exposed by useStrategy hook */
export interface StrategyState {
  /** Strategy config */
  config: StrategyConfig;
  /** Current fuel state */
  fuel: FuelState;
  /** All stints (completed + current) */
  stints: Stint[];
  /** Current active stint (null if not in a stint) */
  currentStint: Stint | null;
  /** All pit stops */
  pitStops: PitStop[];
  /** Whether the car is currently detected as in the pits */
  inPits: boolean;
  /** Pit window analysis from simulation */
  pitWindow: PitWindowAnalysis;
  /** Race elapsed time (ms) */
  raceElapsedMs: number;
  /** Race remaining time (ms) */
  raceRemainingMs: number;
  /** Whether the strategy engine is active */
  active: boolean;
}
```

**Step 2: Verify types compile**

Run: `cd web && npx tsc --noEmit`
Expected: No errors related to strategy.ts

**Step 3: Commit**

```bash
git add web/src/types/strategy.ts
git commit -m "feat(strategy): add type definitions for race strategy calculator"
```

---

## Task 2: Strategy Engine Pure Functions (`web/src/lib/strategy-engine.ts`)

**Files:**
- Create: `web/src/lib/strategy-engine.ts`
- Create: `web/src/__tests__/strategyEngine.test.ts`

**Step 1: Write failing tests for fuel calculations**

```typescript
// web/src/__tests__/strategyEngine.test.ts
import { describe, it, expect } from "vitest";
import {
  computeFuelConsumptionRate,
  computeLapsRemaining,
  linearRegression,
  computeDegradation,
  simulatePitWindows,
} from "../lib/strategy-engine";
import type { FuelReading, Stint, StrategyConfig, DegradationModel } from "../types/strategy";

describe("computeFuelConsumptionRate", () => {
  it("returns gal/lap from fuel readings across laps", () => {
    const readings: FuelReading[] = [
      { gallons: 10, timestamp: 0, source: "live", lapNumber: 1 },
      { gallons: 9.5, timestamp: 60000, source: "live", lapNumber: 2 },
      { gallons: 9.0, timestamp: 120000, source: "live", lapNumber: 3 },
      { gallons: 8.5, timestamp: 180000, source: "live", lapNumber: 4 },
    ];
    expect(computeFuelConsumptionRate(readings)).toBeCloseTo(0.5, 2);
  });

  it("returns 0 with fewer than 2 readings", () => {
    const readings: FuelReading[] = [
      { gallons: 10, timestamp: 0, source: "live", lapNumber: 1 },
    ];
    expect(computeFuelConsumptionRate(readings)).toBe(0);
  });

  it("handles non-uniform consumption", () => {
    const readings: FuelReading[] = [
      { gallons: 10, timestamp: 0, source: "live", lapNumber: 1 },
      { gallons: 9.2, timestamp: 60000, source: "live", lapNumber: 2 },
      { gallons: 8.6, timestamp: 120000, source: "live", lapNumber: 3 },
    ];
    // Average: (0.8 + 0.6) / 2 = 0.7
    expect(computeFuelConsumptionRate(readings)).toBeCloseTo(0.7, 2);
  });
});

describe("computeLapsRemaining", () => {
  it("divides current level by consumption rate", () => {
    expect(computeLapsRemaining(5.0, 0.5)).toBe(10);
  });

  it("returns Infinity when consumption is 0", () => {
    expect(computeLapsRemaining(5.0, 0)).toBe(Infinity);
  });

  it("returns 0 when fuel is 0", () => {
    expect(computeLapsRemaining(0, 0.5)).toBe(0);
  });
});

describe("linearRegression", () => {
  it("computes slope and intercept for perfect linear data", () => {
    // y = 2x + 100 (lap times getting slower by 2ms per lap)
    const points = [
      { x: 1, y: 102 },
      { x: 2, y: 104 },
      { x: 3, y: 106 },
      { x: 4, y: 108 },
    ];
    const result = linearRegression(points);
    expect(result.slope).toBeCloseTo(2, 4);
    expect(result.intercept).toBeCloseTo(100, 4);
    expect(result.rSquared).toBeCloseTo(1.0, 4);
  });

  it("returns zeros for fewer than 2 points", () => {
    const result = linearRegression([{ x: 1, y: 100 }]);
    expect(result.slope).toBe(0);
    expect(result.intercept).toBe(0);
    expect(result.rSquared).toBe(0);
  });

  it("computes reasonable R² for noisy data", () => {
    const points = [
      { x: 1, y: 100 },
      { x: 2, y: 103 },
      { x: 3, y: 101 },
      { x: 4, y: 105 },
      { x: 5, y: 104 },
    ];
    const result = linearRegression(points);
    expect(result.slope).toBeGreaterThan(0);
    expect(result.rSquared).toBeGreaterThan(0);
    expect(result.rSquared).toBeLessThan(1);
  });
});

describe("computeDegradation", () => {
  it("builds a degradation model from stint lap data", () => {
    // Lap times: 120s, 120.5s, 121s, 121.5s, 122s (steadily degrading)
    const lapDurations = [120000, 120500, 121000, 121500, 122000];
    const tpsValues = [50, 51, 52, 53, 54]; // increasing TPS = compensating
    const result = computeDegradation(lapDurations, tpsValues);
    expect(result.slopeMs).toBeGreaterThan(0); // getting slower
    expect(result.baselineLapMs).toBeCloseTo(120000, -2);
    expect(result.tpsTrend).toBeGreaterThan(0); // TPS increasing
    expect(result.sampleSize).toBe(5);
  });

  it("returns null with fewer than 3 laps", () => {
    const result = computeDegradation([120000, 121000], [50, 51]);
    expect(result).toBeNull();
  });
});

describe("simulatePitWindows", () => {
  const baseConfig: StrategyConfig = {
    raceDurationMs: 3600000, // 1 hour
    raceStartTime: 0,
    tankCapacityGal: 12,
    pitCostMs: 300000, // 5 minutes
    pitSpeedThreshold: 2.2,
    pitDetectDurationMs: 30000,
    fuelTopic: "FUEL_LEVEL",
    fuelStaleLaps: 3,
  };

  it("returns simulation results for candidate pit laps", () => {
    const results = simulatePitWindows({
      currentLap: 10,
      raceRemainingMs: 2400000, // 40 min remaining
      avgLapMs: 120000, // 2 min laps
      fuelLevel: 5.0,
      consumptionPerLap: 0.5,
      degradation: {
        slopeMs: 200,
        rSquared: 0.9,
        baselineLapMs: 120000,
        tpsTrend: 0,
        sampleSize: 10,
      },
      config: baseConfig,
    });

    expect(results.length).toBeGreaterThan(0);
    // Each result should have required fields
    for (const r of results) {
      expect(r.pitAtLap).toBeGreaterThan(10);
      expect(r.projectedTotalLaps).toBeGreaterThan(0);
      expect(typeof r.fuelShortfall).toBe("boolean");
    }
  });

  it("flags fuel shortfall when tank runs out before pit lap", () => {
    const results = simulatePitWindows({
      currentLap: 10,
      raceRemainingMs: 3600000,
      avgLapMs: 120000,
      fuelLevel: 1.0, // very low
      consumptionPerLap: 0.5,
      degradation: null,
      config: baseConfig,
    });

    // Late pit scenarios should have fuel shortfall
    const latePit = results.find((r) => r.pitAtLap > 12);
    if (latePit) {
      expect(latePit.fuelShortfall).toBe(true);
    }
  });

  it("returns empty array when no race time remaining", () => {
    const results = simulatePitWindows({
      currentLap: 10,
      raceRemainingMs: 0,
      avgLapMs: 120000,
      fuelLevel: 5.0,
      consumptionPerLap: 0.5,
      degradation: null,
      config: baseConfig,
    });
    expect(results).toEqual([]);
  });
});
```

**Step 2: Run tests to verify they fail**

Run: `cd web && npx vitest run src/__tests__/strategyEngine.test.ts`
Expected: FAIL — module `../lib/strategy-engine` not found

**Step 3: Implement the strategy engine**

```typescript
// web/src/lib/strategy-engine.ts
import type {
  FuelReading,
  DegradationModel,
  StrategyConfig,
  SimResult,
  PitWindowAnalysis,
  PitWindowStatus,
} from "../types/strategy";

// ── Fuel Calculations ────────────────────────────────

/**
 * Compute average fuel consumption rate in gallons per lap.
 * Uses consecutive readings that have lap numbers to compute per-lap deltas.
 */
export function computeFuelConsumptionRate(readings: FuelReading[]): number {
  // Filter to readings with lap numbers and sort by lap
  const withLaps = readings
    .filter((r) => r.lapNumber !== null)
    .sort((a, b) => a.lapNumber! - b.lapNumber!);

  if (withLaps.length < 2) return 0;

  let totalConsumed = 0;
  let count = 0;
  for (let i = 1; i < withLaps.length; i++) {
    const delta = withLaps[i - 1].gallons - withLaps[i].gallons;
    if (delta > 0) {
      totalConsumed += delta;
      count++;
    }
  }

  return count > 0 ? totalConsumed / count : 0;
}

/**
 * Compute estimated laps remaining given current fuel and consumption rate.
 */
export function computeLapsRemaining(
  currentGallons: number,
  consumptionPerLap: number,
): number {
  if (currentGallons <= 0) return 0;
  if (consumptionPerLap <= 0) return Infinity;
  return Math.floor(currentGallons / consumptionPerLap);
}

// ── Linear Regression ────────────────────────────────

export interface RegressionResult {
  slope: number;
  intercept: number;
  rSquared: number;
}

/**
 * Simple least-squares linear regression.
 */
export function linearRegression(
  points: Array<{ x: number; y: number }>,
): RegressionResult {
  const n = points.length;
  if (n < 2) return { slope: 0, intercept: 0, rSquared: 0 };

  let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
  for (const p of points) {
    sumX += p.x;
    sumY += p.y;
    sumXY += p.x * p.y;
    sumXX += p.x * p.x;
  }

  const denom = n * sumXX - sumX * sumX;
  if (denom === 0) return { slope: 0, intercept: 0, rSquared: 0 };

  const slope = (n * sumXY - sumX * sumY) / denom;
  const intercept = (sumY - slope * sumX) / n;

  // R² calculation
  const meanY = sumY / n;
  let ssRes = 0, ssTot = 0;
  for (const p of points) {
    const predicted = slope * p.x + intercept;
    ssRes += (p.y - predicted) ** 2;
    ssTot += (p.y - meanY) ** 2;
  }
  const rSquared = ssTot === 0 ? 0 : 1 - ssRes / ssTot;

  return { slope, intercept, rSquared };
}

// ── Degradation Model ────────────────────────────────

/**
 * Build a degradation model from stint lap durations and optional TPS data.
 * Returns null if insufficient data (< 3 laps).
 */
export function computeDegradation(
  lapDurations: number[],
  tpsValues?: number[],
): DegradationModel | null {
  if (lapDurations.length < 3) return null;

  const points = lapDurations.map((d, i) => ({ x: i + 1, y: d }));
  const reg = linearRegression(points);

  let tpsTrend = 0;
  if (tpsValues && tpsValues.length >= 3) {
    const tpsPoints = tpsValues.map((v, i) => ({ x: i + 1, y: v }));
    const tpsReg = linearRegression(tpsPoints);
    tpsTrend = tpsReg.slope;
  }

  return {
    slopeMs: reg.slope,
    rSquared: reg.rSquared,
    baselineLapMs: reg.intercept,
    tpsTrend,
    sampleSize: lapDurations.length,
  };
}

// ── Pit Window Simulation ────────────────────────────

export interface SimulationInput {
  currentLap: number;
  raceRemainingMs: number;
  avgLapMs: number;
  fuelLevel: number;
  consumptionPerLap: number;
  degradation: DegradationModel | null;
  config: StrategyConfig;
}

/**
 * Simulate multiple pit-stop timing scenarios.
 * For each candidate "pit at lap N", projects forward to race end and
 * computes total laps, fuel status, and time cost.
 */
export function simulatePitWindows(input: SimulationInput): SimResult[] {
  const {
    currentLap,
    raceRemainingMs,
    avgLapMs,
    fuelLevel,
    consumptionPerLap,
    degradation,
    config,
  } = input;

  if (raceRemainingMs <= 0 || avgLapMs <= 0) return [];

  // How many laps could potentially fit in remaining time (upper bound)
  const maxProjectedLaps = Math.ceil(raceRemainingMs / (avgLapMs * 0.8)) + 2;

  // Candidate pit laps: every 2 laps from "pit next lap" to "fuel runs out"
  const maxFuelLaps = consumptionPerLap > 0
    ? Math.floor(fuelLevel / consumptionPerLap)
    : maxProjectedLaps;

  const candidates: number[] = [];
  for (let offset = 1; offset <= Math.min(maxFuelLaps + 3, maxProjectedLaps); offset += 2) {
    candidates.push(currentLap + offset);
  }
  // Always include the fuel limit lap
  const fuelLimitLap = currentLap + maxFuelLaps;
  if (!candidates.includes(fuelLimitLap) && maxFuelLaps > 0) {
    candidates.push(fuelLimitLap);
  }
  candidates.sort((a, b) => a - b);

  const results: SimResult[] = [];

  for (const pitLap of candidates) {
    let elapsed = 0;
    let fuel = fuelLevel;
    let totalLaps = currentLap;
    let fuelShortfall = false;
    let totalPitTime = 0;
    let pitted = false;

    // Project laps forward
    for (let lap = currentLap + 1; elapsed < raceRemainingMs; lap++) {
      // Compute projected lap time
      let lapTime = avgLapMs;
      if (degradation && degradation.rSquared > 0.3) {
        const lapInStint = pitted ? (lap - pitLap) : (lap - currentLap);
        lapTime = degradation.baselineLapMs + degradation.slopeMs * lapInStint;
        // Don't let projected laps go below 70% of baseline
        lapTime = Math.max(lapTime, degradation.baselineLapMs * 0.7);
      }

      // Check for pit stop
      if (!pitted && lap >= pitLap) {
        elapsed += config.pitCostMs;
        totalPitTime += config.pitCostMs;
        fuel = config.tankCapacityGal;
        pitted = true;
        if (elapsed >= raceRemainingMs) break;
      }

      // Check fuel
      if (consumptionPerLap > 0) {
        fuel -= consumptionPerLap;
        if (fuel < 0 && !pitted) {
          fuelShortfall = true;
          break;
        }
      }

      elapsed += lapTime;
      if (elapsed <= raceRemainingMs) {
        totalLaps = lap;
      }
    }

    results.push({
      pitAtLap: pitLap,
      projectedTotalLaps: totalLaps,
      fuelAtPit: Math.max(0, fuelLevel - consumptionPerLap * (pitLap - currentLap)),
      totalPitTimeMs: totalPitTime,
      fuelShortfall,
    });
  }

  return results;
}

/**
 * Analyze simulation results and produce a pit window recommendation.
 */
export function analyzePitWindow(
  simResults: SimResult[],
  currentLap: number,
  fuelLapsRemaining: number,
): PitWindowAnalysis {
  if (simResults.length === 0) {
    return {
      status: "green",
      optimalWindow: null,
      recommendation: "Insufficient data for pit window analysis",
      timeToWindowMs: null,
      simResults: [],
    };
  }

  // Find the scenario(s) that maximize total laps without fuel shortfall
  const viable = simResults.filter((r) => !r.fuelShortfall);
  const best = viable.length > 0
    ? viable.reduce((a, b) => a.projectedTotalLaps >= b.projectedTotalLaps ? a : b)
    : simResults[0];

  // Optimal window = all scenarios within 1 lap of best
  const threshold = best.projectedTotalLaps - 1;
  const optimalScenarios = (viable.length > 0 ? viable : simResults)
    .filter((r) => r.projectedTotalLaps >= threshold);

  const optimalWindow: [number, number] | null = optimalScenarios.length > 0
    ? [
        Math.min(...optimalScenarios.map((s) => s.pitAtLap)),
        Math.max(...optimalScenarios.map((s) => s.pitAtLap)),
      ]
    : null;

  // Determine status
  let status: PitWindowStatus = "green";
  if (fuelLapsRemaining <= 2 || (optimalWindow && currentLap >= optimalWindow[1])) {
    status = "red";
  } else if (
    fuelLapsRemaining <= 5 ||
    (optimalWindow && currentLap >= optimalWindow[0] - 2)
  ) {
    status = "yellow";
  }

  // Recommendation text
  let recommendation: string;
  if (status === "red") {
    recommendation = fuelLapsRemaining <= 2
      ? `PIT NOW — ${fuelLapsRemaining} laps of fuel remaining`
      : `Pit window closing — pit within ${optimalWindow ? optimalWindow[1] - currentLap : 0} laps`;
  } else if (status === "yellow" && optimalWindow) {
    recommendation = `Pit window opens in ${optimalWindow[0] - currentLap} laps (lap ${optimalWindow[0]}-${optimalWindow[1]})`;
  } else if (optimalWindow) {
    recommendation = `Optimal pit window: lap ${optimalWindow[0]}-${optimalWindow[1]} (${fuelLapsRemaining} laps of fuel)`;
  } else {
    recommendation = `${fuelLapsRemaining} laps of fuel remaining`;
  }

  return {
    status,
    optimalWindow,
    recommendation,
    timeToWindowMs: null, // computed by the hook with real lap times
    simResults,
  };
}
```

**Step 4: Run tests to verify they pass**

Run: `cd web && npx vitest run src/__tests__/strategyEngine.test.ts`
Expected: All tests PASS

**Step 5: Commit**

```bash
git add web/src/lib/strategy-engine.ts web/src/__tests__/strategyEngine.test.ts
git commit -m "feat(strategy): add pure strategy engine with fuel, degradation, and pit simulation"
```

---

## Task 3: Database Schema for Stints and Pit Stops

**Files:**
- Modify: `server/src/migrate.ts` (append new tables)

**Step 1: Add stints and pit_stops tables to the migration**

Append to the `MIGRATIONS` string in `server/src/migrate.ts`:

```sql
CREATE TABLE IF NOT EXISTS stints (
  id BIGSERIAL PRIMARY KEY,
  session_id BIGINT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  stint_number INTEGER NOT NULL,
  driver_id BIGINT REFERENCES drivers(id),
  start_time TIMESTAMPTZ NOT NULL,
  end_time TIMESTAMPTZ,
  start_lap INTEGER,
  end_lap INTEGER,
  start_fuel REAL,
  end_fuel REAL,
  degradation_slope REAL,
  degradation_r_squared REAL,
  degradation_baseline REAL,
  UNIQUE(session_id, stint_number)
);

CREATE TABLE IF NOT EXISTS pit_stops (
  id BIGSERIAL PRIMARY KEY,
  session_id BIGINT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  in_time TIMESTAMPTZ NOT NULL,
  out_time TIMESTAMPTZ,
  duration_ms INTEGER,
  fuel_added REAL,
  tires_changed BOOLEAN NOT NULL DEFAULT false,
  next_driver_id BIGINT REFERENCES drivers(id)
);

CREATE INDEX IF NOT EXISTS idx_stints_session ON stints(session_id);
CREATE INDEX IF NOT EXISTS idx_pit_stops_session ON pit_stops(session_id);
```

**Step 2: Verify the server still builds**

Run: `cd server && npx tsc --noEmit`
Expected: No errors

**Step 3: Commit**

```bash
git add server/src/migrate.ts
git commit -m "feat(strategy): add stints and pit_stops tables to migration schema"
```

---

## Task 4: Server API for Stints and Pit Stops (`server/src/strategy-api.ts`)

**Files:**
- Create: `server/src/strategy-api.ts`
- Modify: `server/src/index.ts` (register routes)

**Step 1: Create the strategy API router**

```typescript
// server/src/strategy-api.ts
import { Router, type Router as RouterType } from "express";
import { pool } from "./db.js";

export function createStrategyRouter(): RouterType {
  const router = Router({ mergeParams: true });

  // GET /api/sessions/:id/stints — list stints for a session
  router.get("/stints", async (req, res) => {
    const sessionId = parseInt(req.params.id, 10);
    if (isNaN(sessionId)) {
      res.status(400).json({ error: "Invalid session ID" });
      return;
    }

    try {
      const result = await pool.query(
        `SELECT s.*, d.name as driver_name
         FROM stints s
         LEFT JOIN drivers d ON s.driver_id = d.id
         WHERE s.session_id = $1
         ORDER BY s.stint_number ASC`,
        [sessionId]
      );
      res.json({ stints: result.rows });
    } catch (err) {
      res.status(500).json({ error: "Failed to list stints", detail: String(err) });
    }
  });

  // POST /api/sessions/:id/stints — create or update a stint
  router.post("/stints", async (req, res) => {
    const sessionId = parseInt(req.params.id, 10);
    if (isNaN(sessionId)) {
      res.status(400).json({ error: "Invalid session ID" });
      return;
    }

    const {
      stintNumber, driverId, startTime, endTime,
      startLap, endLap, startFuel, endFuel,
      degradationSlope, degradationRSquared, degradationBaseline,
    } = req.body as {
      stintNumber: number;
      driverId?: number | null;
      startTime: string;
      endTime?: string | null;
      startLap?: number | null;
      endLap?: number | null;
      startFuel?: number | null;
      endFuel?: number | null;
      degradationSlope?: number | null;
      degradationRSquared?: number | null;
      degradationBaseline?: number | null;
    };

    if (stintNumber === undefined || !startTime) {
      res.status(400).json({ error: "Missing required fields: stintNumber, startTime" });
      return;
    }

    try {
      const result = await pool.query(
        `INSERT INTO stints (
           session_id, stint_number, driver_id, start_time, end_time,
           start_lap, end_lap, start_fuel, end_fuel,
           degradation_slope, degradation_r_squared, degradation_baseline
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         ON CONFLICT (session_id, stint_number) DO UPDATE SET
           driver_id = EXCLUDED.driver_id,
           end_time = EXCLUDED.end_time,
           start_lap = EXCLUDED.start_lap,
           end_lap = EXCLUDED.end_lap,
           start_fuel = EXCLUDED.start_fuel,
           end_fuel = EXCLUDED.end_fuel,
           degradation_slope = EXCLUDED.degradation_slope,
           degradation_r_squared = EXCLUDED.degradation_r_squared,
           degradation_baseline = EXCLUDED.degradation_baseline
         RETURNING *`,
        [
          sessionId, stintNumber, driverId ?? null, startTime, endTime ?? null,
          startLap ?? null, endLap ?? null, startFuel ?? null, endFuel ?? null,
          degradationSlope ?? null, degradationRSquared ?? null, degradationBaseline ?? null,
        ]
      );
      res.status(201).json(result.rows[0]);
    } catch (err) {
      res.status(500).json({ error: "Failed to save stint", detail: String(err) });
    }
  });

  // GET /api/sessions/:id/pitstops — list pit stops for a session
  router.get("/pitstops", async (req, res) => {
    const sessionId = parseInt(req.params.id, 10);
    if (isNaN(sessionId)) {
      res.status(400).json({ error: "Invalid session ID" });
      return;
    }

    try {
      const result = await pool.query(
        `SELECT ps.*, d.name as next_driver_name
         FROM pit_stops ps
         LEFT JOIN drivers d ON ps.next_driver_id = d.id
         WHERE ps.session_id = $1
         ORDER BY ps.in_time ASC`,
        [sessionId]
      );
      res.json({ pitStops: result.rows });
    } catch (err) {
      res.status(500).json({ error: "Failed to list pit stops", detail: String(err) });
    }
  });

  // POST /api/sessions/:id/pitstops — record a pit stop
  router.post("/pitstops", async (req, res) => {
    const sessionId = parseInt(req.params.id, 10);
    if (isNaN(sessionId)) {
      res.status(400).json({ error: "Invalid session ID" });
      return;
    }

    const { inTime, outTime, durationMs, fuelAdded, tiresChanged, nextDriverId } = req.body as {
      inTime: string;
      outTime?: string | null;
      durationMs?: number | null;
      fuelAdded?: number | null;
      tiresChanged?: boolean;
      nextDriverId?: number | null;
    };

    if (!inTime) {
      res.status(400).json({ error: "Missing required field: inTime" });
      return;
    }

    try {
      const result = await pool.query(
        `INSERT INTO pit_stops (session_id, in_time, out_time, duration_ms, fuel_added, tires_changed, next_driver_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [sessionId, inTime, outTime ?? null, durationMs ?? null, fuelAdded ?? null, tiresChanged ?? false, nextDriverId ?? null]
      );
      res.status(201).json(result.rows[0]);
    } catch (err) {
      res.status(500).json({ error: "Failed to save pit stop", detail: String(err) });
    }
  });

  // PUT /api/sessions/:id/pitstops/:pitId — update a pit stop (e.g. add out_time)
  router.put("/pitstops/:pitId", async (req, res) => {
    const sessionId = parseInt(req.params.id, 10);
    const pitId = parseInt(req.params.pitId, 10);
    if (isNaN(sessionId) || isNaN(pitId)) {
      res.status(400).json({ error: "Invalid IDs" });
      return;
    }

    const { outTime, durationMs, fuelAdded, tiresChanged, nextDriverId } = req.body as {
      outTime?: string | null;
      durationMs?: number | null;
      fuelAdded?: number | null;
      tiresChanged?: boolean;
      nextDriverId?: number | null;
    };

    const setClauses: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    if (outTime !== undefined) { setClauses.push(`out_time = $${idx++}`); values.push(outTime); }
    if (durationMs !== undefined) { setClauses.push(`duration_ms = $${idx++}`); values.push(durationMs); }
    if (fuelAdded !== undefined) { setClauses.push(`fuel_added = $${idx++}`); values.push(fuelAdded); }
    if (tiresChanged !== undefined) { setClauses.push(`tires_changed = $${idx++}`); values.push(tiresChanged); }
    if (nextDriverId !== undefined) { setClauses.push(`next_driver_id = $${idx++}`); values.push(nextDriverId); }

    if (setClauses.length === 0) {
      res.status(400).json({ error: "No fields to update" });
      return;
    }

    values.push(pitId, sessionId);

    try {
      const result = await pool.query(
        `UPDATE pit_stops SET ${setClauses.join(", ")} WHERE id = $${idx++} AND session_id = $${idx} RETURNING *`,
        values
      );
      if (result.rows.length === 0) {
        res.status(404).json({ error: "Pit stop not found" });
        return;
      }
      res.json(result.rows[0]);
    } catch (err) {
      res.status(500).json({ error: "Failed to update pit stop", detail: String(err) });
    }
  });

  return router;
}
```

**Step 2: Register routes in index.ts**

Add to `server/src/index.ts` after the existing session routes:

```typescript
import { createStrategyRouter } from "./strategy-api.js";
// ...
app.use("/api/sessions/:id", createStrategyRouter());
```

**Step 3: Verify the server still builds**

Run: `cd server && npx tsc --noEmit`
Expected: No errors

**Step 4: Commit**

```bash
git add server/src/strategy-api.ts server/src/index.ts
git commit -m "feat(strategy): add API endpoints for stints and pit stops"
```

---

## Task 5: Strategy Hook (`web/src/hooks/useStrategy.ts`)

**Files:**
- Create: `web/src/hooks/useStrategy.ts`

**Step 1: Implement the useStrategy hook**

This hook wires together:
- Live fuel level from MQTT metrics
- GPS speed for pit detection
- Lap completions for stint tracking and degradation
- TPS values for degradation model
- Pit window simulation on each lap completion
- Persistence to server API

```typescript
// web/src/hooks/useStrategy.ts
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
  DegradationModel,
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

  return {
    ...state,
    startRace,
    reset,
    addManualFuel,
    updateConfig,
    setActive,
  };
}
```

**Step 2: Verify it compiles**

Run: `cd web && npx tsc --noEmit`
Expected: No errors

**Step 3: Commit**

```bash
git add web/src/hooks/useStrategy.ts
git commit -m "feat(strategy): add useStrategy hook with fuel, pit detection, and simulation"
```

---

## Task 6: Strategy Panel Component (`web/src/components/StrategyPanel.tsx`)

**Files:**
- Create: `web/src/components/StrategyPanel.tsx`
- Modify: `web/src/App.css` (add strategy panel styles)

**Step 1: Create the StrategyPanel component**

```tsx
// web/src/components/StrategyPanel.tsx
import { useState, useCallback } from "react";
import type { StrategyState, StrategyConfig, PitWindowStatus } from "../types/strategy";

interface StrategyPanelProps {
  state: StrategyState;
  onStartRace: () => void;
  onReset: () => void;
  onAddFuel: (gallons: number) => void;
  onUpdateConfig: (patch: Partial<StrategyConfig>) => void;
}

const STATUS_COLORS: Record<PitWindowStatus, string> = {
  green: "#22c55e",
  yellow: "#eab308",
  red: "#ef4444",
};

function formatTime(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatDuration(ms: number): string {
  const min = Math.floor(ms / 60000);
  const sec = Math.floor((ms % 60000) / 1000);
  return `${min}m ${sec}s`;
}

export function StrategyPanel({
  state,
  onStartRace,
  onReset,
  onAddFuel,
  onUpdateConfig,
}: StrategyPanelProps) {
  const [fuelInput, setFuelInput] = useState("");
  const [configOpen, setConfigOpen] = useState(false);

  const handleAddFuel = useCallback(() => {
    const val = parseFloat(fuelInput);
    if (!isNaN(val) && val > 0) {
      onAddFuel(val);
      setFuelInput("");
    }
  }, [fuelInput, onAddFuel]);

  // ── Not started state ──
  if (!state.active) {
    return (
      <div className="strategy-panel">
        <div className="strategy-panel__header">
          <span className="strategy-panel__title">Strategy</span>
          <button className="strategy-panel__config-btn" onClick={() => setConfigOpen(!configOpen)}>
            Config
          </button>
        </div>
        {configOpen && (
          <div className="strategy-panel__config">
            <label>
              Race duration (hours):
              <input
                type="number"
                value={state.config.raceDurationMs / 3600000}
                onChange={(e) => onUpdateConfig({ raceDurationMs: parseFloat(e.target.value) * 3600000 })}
                min={0.5}
                step={0.5}
              />
            </label>
            <label>
              Tank capacity (gal):
              <input
                type="number"
                value={state.config.tankCapacityGal}
                onChange={(e) => onUpdateConfig({ tankCapacityGal: parseFloat(e.target.value) })}
                min={1}
                step={0.5}
              />
            </label>
            <label>
              Pit cost (min):
              <input
                type="number"
                value={state.config.pitCostMs / 60000}
                onChange={(e) => onUpdateConfig({ pitCostMs: parseFloat(e.target.value) * 60000 })}
                min={1}
                step={0.5}
              />
            </label>
          </div>
        )}
        <div className="strategy-panel__start">
          <div className="strategy-panel__fuel-entry">
            <input
              type="number"
              placeholder="Starting fuel (gal)"
              value={fuelInput}
              onChange={(e) => setFuelInput(e.target.value)}
              min={0}
              step={0.1}
            />
            <button onClick={handleAddFuel} disabled={!fuelInput}>Set</button>
          </div>
          <button className="strategy-panel__start-btn" onClick={onStartRace}>
            Start Race
          </button>
        </div>
      </div>
    );
  }

  // ── Active race state ──
  const { fuel, pitWindow, stints, pitStops, inPits, raceElapsedMs, raceRemainingMs, currentStint } = state;

  return (
    <div className="strategy-panel">
      <div className="strategy-panel__header">
        <span className="strategy-panel__title">
          Strategy
          {inPits && <span className="strategy-panel__pit-badge">IN PITS</span>}
        </span>
        <span className="strategy-panel__race-clock">
          {formatTime(raceElapsedMs)} / {formatTime(state.config.raceDurationMs)}
        </span>
        <button className="strategy-panel__reset-btn" onClick={onReset}>Reset</button>
      </div>

      <div className="strategy-panel__body">
        {/* Pit Window Status */}
        <div
          className="strategy-panel__pit-window"
          style={{ borderLeftColor: STATUS_COLORS[pitWindow.status] }}
        >
          <div
            className="strategy-panel__pit-status"
            style={{ color: STATUS_COLORS[pitWindow.status] }}
          >
            {pitWindow.status.toUpperCase()}
          </div>
          <div className="strategy-panel__pit-rec">{pitWindow.recommendation}</div>
        </div>

        {/* Fuel */}
        <div className="strategy-panel__fuel">
          <div className="strategy-panel__fuel-level">
            <span className="strategy-panel__label">Fuel</span>
            <span className="strategy-panel__value">
              {fuel.currentLevel.toFixed(1)} gal
            </span>
            <span className="strategy-panel__source">({fuel.source})</span>
          </div>
          <div className="strategy-panel__fuel-stats">
            <span>{fuel.consumptionPerLap.toFixed(2)} gal/lap</span>
            <span>{fuel.lapsRemaining === Infinity ? "--" : fuel.lapsRemaining} laps left</span>
          </div>
          <div className="strategy-panel__fuel-entry">
            <input
              type="number"
              placeholder="Manual fuel (gal)"
              value={fuelInput}
              onChange={(e) => setFuelInput(e.target.value)}
              min={0}
              step={0.1}
            />
            <button onClick={handleAddFuel} disabled={!fuelInput}>Set</button>
          </div>
        </div>

        {/* Current Stint */}
        {currentStint && (
          <div className="strategy-panel__stint">
            <span className="strategy-panel__label">
              Stint {currentStint.number}
              {currentStint.driverName && ` — ${currentStint.driverName}`}
            </span>
            <span>{currentStint.laps.length} laps</span>
            {currentStint.degradation && currentStint.degradation.sampleSize >= 3 && (
              <span className="strategy-panel__deg">
                Deg: {currentStint.degradation.slopeMs > 0 ? "+" : ""}
                {(currentStint.degradation.slopeMs / 1000).toFixed(2)}s/lap
                (R²={currentStint.degradation.rSquared.toFixed(2)})
              </span>
            )}
          </div>
        )}

        {/* Stint & Pit Summary */}
        <div className="strategy-panel__summary">
          <span>{stints.length} stint{stints.length !== 1 ? "s" : ""}</span>
          <span>{pitStops.length} pit{pitStops.length !== 1 ? "s" : ""}</span>
          {pitStops.length > 0 && (
            <span>
              Avg pit: {formatDuration(
                pitStops
                  .filter((p) => p.durationMs !== null)
                  .reduce((s, p) => s + p.durationMs!, 0) /
                  Math.max(1, pitStops.filter((p) => p.durationMs !== null).length)
              )}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
```

**Step 2: Add CSS styles**

Append to `web/src/App.css`:

```css
/* ── Strategy Panel ────────────────────────────────── */

.strategy-panel {
  background: #1a1a2e;
  border-radius: 8px;
  padding: 8px 12px;
  font-size: 0.85rem;
  min-width: 280px;
}

.strategy-panel__header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}

.strategy-panel__title {
  font-weight: 600;
  font-size: 0.9rem;
  flex: 1;
  display: flex;
  align-items: center;
  gap: 6px;
}

.strategy-panel__pit-badge {
  background: #ef4444;
  color: #fff;
  font-size: 0.7rem;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 4px;
  animation: pit-pulse 1s ease-in-out infinite;
}

@keyframes pit-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.5; }
}

.strategy-panel__race-clock {
  font-family: monospace;
  font-size: 0.8rem;
  color: #94a3b8;
}

.strategy-panel__config-btn,
.strategy-panel__reset-btn {
  background: #334155;
  border: none;
  color: #e2e8f0;
  padding: 2px 8px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 0.75rem;
}

.strategy-panel__config-btn:hover,
.strategy-panel__reset-btn:hover {
  background: #475569;
}

.strategy-panel__config {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px;
  background: #0f172a;
  border-radius: 4px;
  margin-bottom: 6px;
}

.strategy-panel__config label {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 0.75rem;
  color: #94a3b8;
}

.strategy-panel__config input {
  width: 60px;
  background: #1e293b;
  border: 1px solid #334155;
  color: #e2e8f0;
  padding: 2px 4px;
  border-radius: 3px;
  font-size: 0.75rem;
  text-align: right;
}

.strategy-panel__body {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.strategy-panel__pit-window {
  border-left: 4px solid;
  padding: 4px 8px;
  background: #0f172a;
  border-radius: 0 4px 4px 0;
}

.strategy-panel__pit-status {
  font-weight: 700;
  font-size: 0.8rem;
}

.strategy-panel__pit-rec {
  font-size: 0.75rem;
  color: #cbd5e1;
}

.strategy-panel__fuel {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.strategy-panel__fuel-level {
  display: flex;
  align-items: baseline;
  gap: 6px;
}

.strategy-panel__label {
  font-size: 0.75rem;
  color: #94a3b8;
}

.strategy-panel__value {
  font-family: monospace;
  font-size: 0.9rem;
  font-weight: 600;
}

.strategy-panel__source {
  font-size: 0.65rem;
  color: #64748b;
}

.strategy-panel__fuel-stats {
  display: flex;
  gap: 12px;
  font-size: 0.75rem;
  color: #94a3b8;
}

.strategy-panel__fuel-entry {
  display: flex;
  gap: 4px;
  margin-top: 2px;
}

.strategy-panel__fuel-entry input {
  flex: 1;
  background: #1e293b;
  border: 1px solid #334155;
  color: #e2e8f0;
  padding: 3px 6px;
  border-radius: 4px;
  font-size: 0.75rem;
}

.strategy-panel__fuel-entry button {
  background: #334155;
  border: none;
  color: #e2e8f0;
  padding: 3px 8px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 0.75rem;
}

.strategy-panel__fuel-entry button:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.strategy-panel__start {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 6px;
}

.strategy-panel__start-btn {
  background: #22c55e;
  border: none;
  color: #000;
  padding: 6px 12px;
  border-radius: 6px;
  cursor: pointer;
  font-weight: 600;
  font-size: 0.85rem;
}

.strategy-panel__start-btn:hover {
  background: #16a34a;
}

.strategy-panel__stint {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 0.75rem;
  color: #94a3b8;
}

.strategy-panel__deg {
  font-family: monospace;
  color: #fbbf24;
}

.strategy-panel__summary {
  display: flex;
  gap: 12px;
  font-size: 0.7rem;
  color: #64748b;
  border-top: 1px solid #1e293b;
  padding-top: 4px;
}
```

**Step 3: Verify it compiles**

Run: `cd web && npx tsc --noEmit`
Expected: No errors

**Step 4: Commit**

```bash
git add web/src/components/StrategyPanel.tsx web/src/App.css
git commit -m "feat(strategy): add StrategyPanel bottom-panel component with CSS"
```

---

## Task 7: Wire Strategy into App and Layout

**Files:**
- Modify: `web/src/components/Layout.tsx` (add strategy slot)
- Modify: `web/src/App.tsx` (wire useStrategy + StrategyPanel)

**Step 1: Add strategy prop to Layout**

In `web/src/components/Layout.tsx`:
- Add `strategy?: ReactNode` to `LayoutProps`
- Add `strategy` to destructured props
- Include `strategy` in `hasBottomPanels` check
- Render it in the footer (after sessions)

**Step 2: Wire useStrategy in App.tsx**

In `web/src/App.tsx`:
- Import `useStrategy` and `StrategyPanel`
- Call `useStrategy` after the alert engine, passing: `metrics`, `gps`, `lapTimer.laps`, `session.activeSession?.id`, driver info
- Pass the strategy panel to Layout's new `strategy` prop

**Step 3: Verify everything compiles and renders**

Run: `cd web && npx tsc --noEmit && npx vite build`
Expected: Build succeeds with no errors

**Step 4: Run all tests**

Run: `cd web && npx vitest run`
Expected: All tests pass (including new strategy engine tests)

**Step 5: Commit**

```bash
git add web/src/components/Layout.tsx web/src/App.tsx
git commit -m "feat(strategy): wire strategy calculator into dashboard layout"
```

---

## Task 8: Strategy Config in AppConfig

**Files:**
- Modify: `web/src/types/config.ts` (add optional strategy config)

**Step 1: Add strategy config to AppConfig**

In `web/src/types/config.ts`, add:

```typescript
import type { StrategyConfig } from "./strategy";

// In AppConfig interface:
/** Optional race strategy configuration */
strategy?: Partial<StrategyConfig>;
```

This allows strategy defaults to be overridden via the config file. The `useStrategy` hook already has sensible defaults.

**Step 2: Verify it compiles**

Run: `cd web && npx tsc --noEmit`
Expected: No errors

**Step 3: Commit**

```bash
git add web/src/types/config.ts
git commit -m "feat(strategy): add optional strategy config to AppConfig"
```

---

## Task 9: Final Integration Test and Cleanup

**Step 1: Run full build**

Run: `cd web && npx tsc --noEmit && npx vite build`
Expected: Clean build

**Step 2: Run all unit tests**

Run: `cd web && npx vitest run`
Expected: All pass

**Step 3: Run lint**

Run: `cd web && npx eslint .`
Expected: No errors (warnings OK)

**Step 4: Run server build**

Run: `cd server && npx tsc --noEmit`
Expected: No errors

**Step 5: Final commit (if any fixes needed)**

```bash
git add -A
git commit -m "feat(strategy): race strategy calculator with fuel, degradation, pit simulation"
```

---

## Summary of Files

| Action | Path |
|--------|------|
| Create | `web/src/types/strategy.ts` |
| Create | `web/src/lib/strategy-engine.ts` |
| Create | `web/src/__tests__/strategyEngine.test.ts` |
| Create | `web/src/hooks/useStrategy.ts` |
| Create | `web/src/components/StrategyPanel.tsx` |
| Create | `server/src/strategy-api.ts` |
| Modify | `server/src/migrate.ts` |
| Modify | `server/src/index.ts` |
| Modify | `web/src/components/Layout.tsx` |
| Modify | `web/src/App.tsx` |
| Modify | `web/src/App.css` |
| Modify | `web/src/types/config.ts` |
