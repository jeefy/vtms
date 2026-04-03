import { describe, it, expect } from "vitest";
import {
  computeFuelConsumptionRate,
  computeLapsRemaining,
} from "../lib/strategy-engine";
import type { FuelReading } from "../types/strategy";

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
      { gallons: 12, timestamp: 120000, source: "manual", lapNumber: 3 },
      { gallons: 11.5, timestamp: 180000, source: "live", lapNumber: 4 },
    ];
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
    expect(computeLapsRemaining(5.0, 0.7)).toBe(7);
  });
});
