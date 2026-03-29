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
