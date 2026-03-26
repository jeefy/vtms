import { describe, it, expect } from "vitest";
import { segmentsIntersect } from "../hooks/useLapTimer";
import { formatLapTime, formatDelta } from "../components/LapTimerPanel";
import type { GpsCoord } from "../types/lap";

describe("segmentsIntersect", () => {
  it("returns true for crossing segments", () => {
    // X shape: (0,0)-(2,2) crosses (0,2)-(2,0)
    const a1: GpsCoord = { lat: 0, lng: 0 };
    const a2: GpsCoord = { lat: 2, lng: 2 };
    const b1: GpsCoord = { lat: 0, lng: 2 };
    const b2: GpsCoord = { lat: 2, lng: 0 };
    expect(segmentsIntersect(a1, a2, b1, b2)).toBe(true);
  });

  it("returns false for parallel segments", () => {
    // Two horizontal segments at different y
    const a1: GpsCoord = { lat: 0, lng: 0 };
    const a2: GpsCoord = { lat: 0, lng: 2 };
    const b1: GpsCoord = { lat: 1, lng: 0 };
    const b2: GpsCoord = { lat: 1, lng: 2 };
    expect(segmentsIntersect(a1, a2, b1, b2)).toBe(false);
  });

  it("returns false for non-crossing segments", () => {
    // L shape that doesn't touch
    const a1: GpsCoord = { lat: 0, lng: 0 };
    const a2: GpsCoord = { lat: 1, lng: 0 };
    const b1: GpsCoord = { lat: 2, lng: 1 };
    const b2: GpsCoord = { lat: 2, lng: 2 };
    expect(segmentsIntersect(a1, a2, b1, b2)).toBe(false);
  });

  it("returns true for T-intersection (endpoint on segment)", () => {
    // Segment (0,0)-(2,0) and endpoint (1,0)-(1,1)
    const a1: GpsCoord = { lat: 0, lng: 0 };
    const a2: GpsCoord = { lat: 2, lng: 0 };
    const b1: GpsCoord = { lat: 1, lng: 0 };
    const b2: GpsCoord = { lat: 1, lng: 1 };
    expect(segmentsIntersect(a1, a2, b1, b2)).toBe(true);
  });

  it("handles collinear overlapping without crashing", () => {
    // Two overlapping horizontal segments
    const a1: GpsCoord = { lat: 0, lng: 0 };
    const a2: GpsCoord = { lat: 0, lng: 2 };
    const b1: GpsCoord = { lat: 0, lng: 1 };
    const b2: GpsCoord = { lat: 0, lng: 3 };
    // Should return true or false but not throw
    expect(() => segmentsIntersect(a1, a2, b1, b2)).not.toThrow();
  });
});

describe("formatLapTime", () => {
  it("formats 0ms as 0:00.000", () => {
    expect(formatLapTime(0)).toBe("0:00.000");
  });

  it("formats 65432ms as 1:05.432", () => {
    expect(formatLapTime(65432)).toBe("1:05.432");
  });

  it("formats 3723456ms as 62:03.456", () => {
    expect(formatLapTime(3723456)).toBe("62:03.456");
  });
});

describe("formatDelta", () => {
  it("formats -1234ms as -1.234", () => {
    expect(formatDelta(-1234)).toBe("-1.234");
  });

  it("formats 567ms as +0.567", () => {
    expect(formatDelta(567)).toBe("+0.567");
  });
});
