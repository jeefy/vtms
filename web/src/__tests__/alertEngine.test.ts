import { describe, it, expect } from "vitest";
import {
  evaluateThreshold,
  evaluateRate,
  evaluateSessionRelative,
  evaluateCondition,
} from "../lib/alert-engine";
import type { AlertCondition } from "../types/alerts";

describe("evaluateThreshold", () => {
  it("fires when value > threshold", () => {
    expect(evaluateThreshold(120, { type: "threshold", op: "gt", value: 110 })).toBe(true);
  });
  it("does not fire when value <= threshold", () => {
    expect(evaluateThreshold(110, { type: "threshold", op: "gt", value: 110 })).toBe(false);
  });
  it("fires when value < threshold", () => {
    expect(evaluateThreshold(50, { type: "threshold", op: "lt", value: 60 })).toBe(true);
  });
  it("does not fire when value >= threshold (lt)", () => {
    expect(evaluateThreshold(60, { type: "threshold", op: "lt", value: 60 })).toBe(false);
  });
  it("fires when value >= threshold (gte)", () => {
    expect(evaluateThreshold(110, { type: "threshold", op: "gte", value: 110 })).toBe(true);
  });
  it("fires when value <= threshold (lte)", () => {
    expect(evaluateThreshold(110, { type: "threshold", op: "lte", value: 110 })).toBe(true);
  });
});

describe("evaluateRate", () => {
  it("fires when rate of change exceeds perSecond", () => {
    const samples = [
      { value: 100, timestamp: 0 },
      { value: 110, timestamp: 2000 },
    ];
    expect(evaluateRate(samples, { type: "rate", op: "gt", perSecond: 3 })).toBe(true);
  });
  it("does not fire when rate is below perSecond", () => {
    const samples = [
      { value: 100, timestamp: 0 },
      { value: 102, timestamp: 2000 },
    ];
    expect(evaluateRate(samples, { type: "rate", op: "gt", perSecond: 3 })).toBe(false);
  });
  it("returns false with insufficient samples", () => {
    const samples = [{ value: 100, timestamp: 0 }];
    expect(evaluateRate(samples, { type: "rate", op: "gt", perSecond: 3 })).toBe(false);
  });
  it("returns false with zero duration", () => {
    const samples = [
      { value: 100, timestamp: 1000 },
      { value: 110, timestamp: 1000 },
    ];
    expect(evaluateRate(samples, { type: "rate", op: "gt", perSecond: 3 })).toBe(false);
  });
  it("fires when rate is below (lt) negative threshold", () => {
    const samples = [
      { value: 110, timestamp: 0 },
      { value: 100, timestamp: 2000 },
    ];
    expect(evaluateRate(samples, { type: "rate", op: "lt", perSecond: -3 })).toBe(true);
  });
});

describe("evaluateSessionRelative", () => {
  it("fires when value is above session average by percent", () => {
    const samples = [
      { value: 90, timestamp: 0 },
      { value: 100, timestamp: 1000 },
      { value: 110, timestamp: 2000 },
      { value: 115, timestamp: 3000 },
    ];
    // avg = 103.75, 115 is ~10.8% above → fires at 10% threshold
    expect(
      evaluateSessionRelative(115, samples, {
        type: "session_relative",
        op: "gt",
        percent: 10,
      }),
    ).toBe(true);
  });
  it("does not fire when within percent threshold", () => {
    const samples = [
      { value: 98, timestamp: 0 },
      { value: 100, timestamp: 1000 },
      { value: 102, timestamp: 2000 },
    ];
    // avg = 100, 105 is 5% above → does not fire at 10%
    expect(
      evaluateSessionRelative(105, samples, {
        type: "session_relative",
        op: "gt",
        percent: 10,
      }),
    ).toBe(false);
  });
  it("returns false with empty samples", () => {
    expect(
      evaluateSessionRelative(100, [], {
        type: "session_relative",
        op: "gt",
        percent: 10,
      }),
    ).toBe(false);
  });
  it("fires for lt condition when value is below average", () => {
    const samples = [
      { value: 100, timestamp: 0 },
      { value: 100, timestamp: 1000 },
      { value: 100, timestamp: 2000 },
    ];
    // avg = 100, 85 is -15% → fires at 10% below
    expect(
      evaluateSessionRelative(85, samples, {
        type: "session_relative",
        op: "lt",
        percent: 10,
      }),
    ).toBe(true);
  });
});

describe("evaluateCondition", () => {
  it("dispatches to threshold evaluator", () => {
    const condition: AlertCondition = { type: "threshold", op: "gt", value: 100 };
    expect(evaluateCondition(110, [], condition)).toBe(true);
  });
  it("dispatches to rate evaluator", () => {
    const condition: AlertCondition = { type: "rate", op: "gt", perSecond: 5 };
    const samples = [
      { value: 100, timestamp: 0 },
      { value: 120, timestamp: 1000 },
    ];
    expect(evaluateCondition(120, samples, condition)).toBe(true);
  });
  it("dispatches to session_relative evaluator", () => {
    const condition: AlertCondition = { type: "session_relative", op: "gt", percent: 5 };
    const samples = [
      { value: 100, timestamp: 0 },
      { value: 100, timestamp: 1000 },
    ];
    // avg = 100, 110 is 10% above → fires at 5%
    expect(evaluateCondition(110, samples, condition)).toBe(true);
  });
});
