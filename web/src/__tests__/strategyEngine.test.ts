import { describe, it, expect } from "vitest";
import {
  computeFuelConsumptionRate,
  computeLapsRemaining,
  linearRegression,
  computeDegradation,
  simulatePitWindows,
  analyzePitWindow,
} from "../lib/strategy-engine";
import type { FuelReading, StrategyConfig } from "../types/strategy";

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

  it("ignores readings without lap numbers", () => {
    const readings: FuelReading[] = [
      { gallons: 10, timestamp: 0, source: "live", lapNumber: null },
      { gallons: 9.5, timestamp: 60000, source: "live", lapNumber: 1 },
      { gallons: 9.0, timestamp: 120000, source: "live", lapNumber: 2 },
    ];
    expect(computeFuelConsumptionRate(readings)).toBeCloseTo(0.5, 2);
  });

  it("ignores fuel increases (refueling)", () => {
    const readings: FuelReading[] = [
      { gallons: 10, timestamp: 0, source: "live", lapNumber: 1 },
      { gallons: 9.5, timestamp: 60000, source: "live", lapNumber: 2 },
      { gallons: 12, timestamp: 120000, source: "manual", lapNumber: 3 }, // refuel
      { gallons: 11.5, timestamp: 180000, source: "live", lapNumber: 4 },
    ];
    // Only positive deltas: 0.5 (lap 1->2) and 0.5 (lap 3->4)
    expect(computeFuelConsumptionRate(readings)).toBeCloseTo(0.5, 2);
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

  it("floors the result", () => {
    expect(computeLapsRemaining(5.0, 0.7)).toBe(7); // 7.14 -> 7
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

  it("handles flat data (zero slope)", () => {
    const points = [
      { x: 1, y: 100 },
      { x: 2, y: 100 },
      { x: 3, y: 100 },
    ];
    const result = linearRegression(points);
    expect(result.slope).toBeCloseTo(0, 4);
    expect(result.intercept).toBeCloseTo(100, 4);
    // R² is 0 when all y values are the same (ssTot = 0)
    expect(result.rSquared).toBe(0);
  });
});

describe("computeDegradation", () => {
  it("builds a degradation model from stint lap data", () => {
    // Lap times: 120s, 120.5s, 121s, 121.5s, 122s (steadily degrading)
    const lapDurations = [120000, 120500, 121000, 121500, 122000];
    const tpsValues = [50, 51, 52, 53, 54]; // increasing TPS = compensating
    const result = computeDegradation(lapDurations, tpsValues);
    expect(result).not.toBeNull();
    expect(result!.slopeMs).toBeGreaterThan(0); // getting slower
    expect(result!.baselineLapMs).toBeCloseTo(119500, -2); // intercept at x=0
    expect(result!.tpsTrend).toBeGreaterThan(0); // TPS increasing
    expect(result!.sampleSize).toBe(5);
    expect(result!.rSquared).toBeCloseTo(1.0, 2);
  });

  it("returns null with fewer than 3 laps", () => {
    const result = computeDegradation([120000, 121000], [50, 51]);
    expect(result).toBeNull();
  });

  it("handles missing TPS data", () => {
    const lapDurations = [120000, 120500, 121000, 121500];
    const result = computeDegradation(lapDurations);
    expect(result).not.toBeNull();
    expect(result!.tpsTrend).toBe(0);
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
      fuelLevel: 1.0, // very low — only 2 laps of fuel
      consumptionPerLap: 0.5,
      degradation: null,
      config: baseConfig,
    });

    // Scenarios pitting beyond fuel range (> lap 12) should either
    // barely make it (lap 13 pits right at the limit) or shortfall.
    // A pit at lap 15 is 5 laps away with only 2 laps of fuel → shortfall.
    const veryLatePit = results.find((r) => r.pitAtLap >= 15);
    if (veryLatePit) {
      expect(veryLatePit.fuelShortfall).toBe(true);
    }
    // Pit at lap 11 (1 lap away) should NOT shortfall
    const earlyPit = results.find((r) => r.pitAtLap === 11);
    if (earlyPit) {
      expect(earlyPit.fuelShortfall).toBe(false);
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

describe("analyzePitWindow", () => {
  it("returns green status with no simulation results", () => {
    const result = analyzePitWindow([], 10, 20);
    expect(result.status).toBe("green");
    expect(result.optimalWindow).toBeNull();
  });

  it("returns red status when fuel is critically low", () => {
    const simResults = [
      { pitAtLap: 11, projectedTotalLaps: 25, fuelAtPit: 0.5, totalPitTimeMs: 300000, fuelShortfall: false },
      { pitAtLap: 13, projectedTotalLaps: 24, fuelAtPit: 0, totalPitTimeMs: 300000, fuelShortfall: true },
    ];
    const result = analyzePitWindow(simResults, 10, 2);
    expect(result.status).toBe("red");
    expect(result.recommendation).toContain("PIT NOW");
  });

  it("returns yellow status when approaching pit window", () => {
    const simResults = [
      { pitAtLap: 12, projectedTotalLaps: 30, fuelAtPit: 2.0, totalPitTimeMs: 300000, fuelShortfall: false },
      { pitAtLap: 14, projectedTotalLaps: 30, fuelAtPit: 1.0, totalPitTimeMs: 300000, fuelShortfall: false },
      { pitAtLap: 16, projectedTotalLaps: 29, fuelAtPit: 0, totalPitTimeMs: 300000, fuelShortfall: false },
    ];
    const result = analyzePitWindow(simResults, 10, 5);
    expect(result.status).toBe("yellow");
  });
});
