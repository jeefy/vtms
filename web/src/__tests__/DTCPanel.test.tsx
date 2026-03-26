import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getDtcCategory, getDtcSeverity, formatDtcTime, DTCPanel } from "../components/DTCPanel";
import type { DtcEntry } from "../types/telemetry";

// ---------------------------------------------------------------------------
// getDtcCategory
// ---------------------------------------------------------------------------

describe("getDtcCategory", () => {
  it("returns Powertrain/red for P-codes", () => {
    expect(getDtcCategory("P0300")).toEqual({ label: "Powertrain", color: "#ef4444" });
  });

  it("returns Chassis/yellow for C-codes", () => {
    expect(getDtcCategory("C0035")).toEqual({ label: "Chassis", color: "#facc15" });
  });

  it("returns Body/blue for B-codes", () => {
    expect(getDtcCategory("B0100")).toEqual({ label: "Body", color: "#60a5fa" });
  });

  it("returns Network/purple for U-codes", () => {
    expect(getDtcCategory("U0100")).toEqual({ label: "Network", color: "#a78bfa" });
  });

  it("returns Unknown/gray for unrecognized codes", () => {
    expect(getDtcCategory("X9999")).toEqual({ label: "Unknown", color: "#94a3b8" });
  });

  it("is case-insensitive", () => {
    expect(getDtcCategory("p0420")).toEqual({ label: "Powertrain", color: "#ef4444" });
  });
});

// ---------------------------------------------------------------------------
// getDtcSeverity
// ---------------------------------------------------------------------------

describe("getDtcSeverity", () => {
  it("returns amber for P0xxx (generic/emissions)", () => {
    const result = getDtcSeverity("P0300");
    expect(result.color).toBe("#f59e0b");
    expect(result.label).toContain("Generic");
  });

  it("returns red for P1xxx (manufacturer-specific)", () => {
    const result = getDtcSeverity("P1234");
    expect(result.color).toBe("#ef4444");
    expect(result.label).toContain("Manufacturer");
  });

  it("falls back to category for non-P codes", () => {
    expect(getDtcSeverity("C0035").color).toBe("#facc15");
    expect(getDtcSeverity("U0100").color).toBe("#a78bfa");
  });
});

// ---------------------------------------------------------------------------
// formatDtcTime
// ---------------------------------------------------------------------------

describe("formatDtcTime", () => {
  it("formats a known timestamp as HH:MM:SS", () => {
    // 2024-01-15T14:30:45.000Z
    const ts = new Date("2024-01-15T14:30:45Z").getTime();
    const result = formatDtcTime(ts);
    // Should contain 30:45 somewhere (hour depends on local TZ)
    expect(result).toMatch(/\d{1,2}:\d{2}:\d{2}/);
  });

  it("handles epoch (0)", () => {
    const result = formatDtcTime(0);
    expect(result).toMatch(/\d{1,2}:\d{2}:\d{2}/);
  });

  it("handles current timestamp", () => {
    const result = formatDtcTime(Date.now());
    expect(result).toMatch(/\d{1,2}:\d{2}:\d{2}/);
  });
});

// ---------------------------------------------------------------------------
// DTCPanel component
// ---------------------------------------------------------------------------

const sampleDtcs: DtcEntry[] = [
  { code: "P0300", description: "Random/Multiple Cylinder Misfire Detected", timestamp: 1705312245000 },
  { code: "C0035", description: "Left Front Wheel Speed Circuit", timestamp: 1705312300000 },
  { code: "U0100", description: "Lost Communication with ECM/PCM", timestamp: 1705312350000 },
];

describe("DTCPanel", () => {
  it("renders empty state when no DTCs", () => {
    render(<DTCPanel dtcs={[]} onClearDtcs={() => {}} isConnected={true} />);
    expect(screen.getByText("No active DTCs")).toBeTruthy();
  });

  it("renders DTC entries with correct codes", () => {
    render(<DTCPanel dtcs={sampleDtcs} onClearDtcs={() => {}} isConnected={true} />);
    expect(screen.getByText("P0300")).toBeTruthy();
    expect(screen.getByText("C0035")).toBeTruthy();
    expect(screen.getByText("U0100")).toBeTruthy();
  });

  it("renders descriptions", () => {
    render(<DTCPanel dtcs={sampleDtcs} onClearDtcs={() => {}} isConnected={true} />);
    expect(screen.getByText("Random/Multiple Cylinder Misfire Detected")).toBeTruthy();
  });

  it("shows badge with DTC count", () => {
    render(<DTCPanel dtcs={sampleDtcs} onClearDtcs={() => {}} isConnected={true} />);
    expect(screen.getByText("3")).toBeTruthy();
  });

  it("clear button is disabled when not connected", () => {
    render(<DTCPanel dtcs={sampleDtcs} onClearDtcs={() => {}} isConnected={false} />);
    const btn = screen.getByRole("button", { name: /clear/i });
    expect(btn).toBeInstanceOf(HTMLButtonElement);
    expect((btn as HTMLButtonElement).disabled).toBe(true);
  });

  it("clear button is disabled when no DTCs", () => {
    render(<DTCPanel dtcs={[]} onClearDtcs={() => {}} isConnected={true} />);
    const btn = screen.getByRole("button", { name: /clear/i });
    expect((btn as HTMLButtonElement).disabled).toBe(true);
  });

  it("clear button is enabled when connected and DTCs present", () => {
    render(<DTCPanel dtcs={sampleDtcs} onClearDtcs={() => {}} isConnected={true} />);
    const btn = screen.getByRole("button", { name: /clear/i });
    expect((btn as HTMLButtonElement).disabled).toBe(false);
  });

  it("calls onClearDtcs when clear button clicked", async () => {
    const onClear = vi.fn();
    render(<DTCPanel dtcs={sampleDtcs} onClearDtcs={onClear} isConnected={true} />);
    const btn = screen.getByRole("button", { name: /clear/i });
    await userEvent.click(btn);
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it("renders category labels", () => {
    render(<DTCPanel dtcs={sampleDtcs} onClearDtcs={() => {}} isConnected={true} />);
    expect(screen.getByText("Powertrain")).toBeTruthy();
    expect(screen.getByText("Chassis")).toBeTruthy();
    expect(screen.getByText("Network")).toBeTruthy();
  });
});
