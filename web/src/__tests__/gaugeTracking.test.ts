import { describe, it, expect } from "vitest";
import { updateTelemetryValue } from "../hooks/useTelemetry";
import type { TelemetryValue } from "../types/telemetry";

describe("updateTelemetryValue – min/max/peak tracking", () => {
  const NOW = 1000;

  it("first value initializes min, max, and peak", () => {
    const result = updateTelemetryValue(undefined, "50", 50, NOW);

    expect(result.value).toBe(50);
    expect(result.min).toBe(50);
    expect(result.max).toBe(50);
    expect(result.peak).toBe(50);
    expect(result.peakTimestamp).toBe(NOW);
  });

  it("increasing value updates max and peak", () => {
    const prev: TelemetryValue = {
      raw: "50",
      value: 50,
      timestamp: NOW,
      min: 50,
      max: 50,
      peak: 50,
      peakTimestamp: NOW,
    };

    const result = updateTelemetryValue(prev, "80", 80, NOW + 100);

    expect(result.value).toBe(80);
    expect(result.min).toBe(50);
    expect(result.max).toBe(80);
    expect(result.peak).toBe(80);
    expect(result.peakTimestamp).toBe(NOW + 100);
  });

  it("decreasing value updates min, keeps peak", () => {
    const prev: TelemetryValue = {
      raw: "80",
      value: 80,
      timestamp: NOW,
      min: 50,
      max: 80,
      peak: 80,
      peakTimestamp: NOW,
    };

    const result = updateTelemetryValue(prev, "30", 30, NOW + 200);

    expect(result.value).toBe(30);
    expect(result.min).toBe(30);
    expect(result.max).toBe(80);
    expect(result.peak).toBe(80);
    expect(result.peakTimestamp).toBe(NOW); // unchanged
  });

  it("NaN value preserves previous min/max/peak", () => {
    const prev: TelemetryValue = {
      raw: "50",
      value: 50,
      timestamp: NOW,
      min: 20,
      max: 80,
      peak: 80,
      peakTimestamp: NOW,
    };

    const result = updateTelemetryValue(prev, "bad", NaN, NOW + 300);

    expect(result.value).toBeNaN();
    expect(result.min).toBe(20);
    expect(result.max).toBe(80);
    expect(result.peak).toBe(80);
    expect(result.peakTimestamp).toBe(NOW);
  });

  it("NaN as first value produces NaN min/max/peak", () => {
    const result = updateTelemetryValue(undefined, "bad", NaN, NOW);

    expect(result.value).toBeNaN();
    expect(result.min).toBeNaN();
    expect(result.max).toBeNaN();
    expect(result.peak).toBeNaN();
    expect(result.peakTimestamp).toBe(NOW);
  });

  it("multiple values track correctly over a sequence", () => {
    // Sequence: 50, 70, 30, 90, 60
    let entry = updateTelemetryValue(undefined, "50", 50, 1000);
    expect(entry.min).toBe(50);
    expect(entry.max).toBe(50);
    expect(entry.peak).toBe(50);

    entry = updateTelemetryValue(entry, "70", 70, 1001);
    expect(entry.min).toBe(50);
    expect(entry.max).toBe(70);
    expect(entry.peak).toBe(70);

    entry = updateTelemetryValue(entry, "30", 30, 1002);
    expect(entry.min).toBe(30);
    expect(entry.max).toBe(70);
    expect(entry.peak).toBe(70);
    expect(entry.peakTimestamp).toBe(1001); // peak was set at 70

    entry = updateTelemetryValue(entry, "90", 90, 1003);
    expect(entry.min).toBe(30);
    expect(entry.max).toBe(90);
    expect(entry.peak).toBe(90);
    expect(entry.peakTimestamp).toBe(1003); // new peak

    entry = updateTelemetryValue(entry, "60", 60, 1004);
    expect(entry.min).toBe(30);
    expect(entry.max).toBe(90);
    expect(entry.peak).toBe(90);
    expect(entry.peakTimestamp).toBe(1003); // peak unchanged
  });

  it("equal value does not update peakTimestamp", () => {
    const prev: TelemetryValue = {
      raw: "50",
      value: 50,
      timestamp: NOW,
      min: 50,
      max: 50,
      peak: 50,
      peakTimestamp: NOW,
    };

    const result = updateTelemetryValue(prev, "50", 50, NOW + 500);

    expect(result.peak).toBe(50);
    expect(result.peakTimestamp).toBe(NOW); // unchanged — equal, not greater
  });

  it("negative values track correctly", () => {
    let entry = updateTelemetryValue(undefined, "-10", -10, 1000);
    expect(entry.min).toBe(-10);
    expect(entry.max).toBe(-10);

    entry = updateTelemetryValue(entry, "-20", -20, 1001);
    expect(entry.min).toBe(-20);
    expect(entry.max).toBe(-10);

    entry = updateTelemetryValue(entry, "5", 5, 1002);
    expect(entry.min).toBe(-20);
    expect(entry.max).toBe(5);
    expect(entry.peak).toBe(5);
  });

  it("zero value is tracked (not treated as falsy)", () => {
    const result = updateTelemetryValue(undefined, "0", 0, NOW);

    expect(result.min).toBe(0);
    expect(result.max).toBe(0);
    expect(result.peak).toBe(0);
  });
});
