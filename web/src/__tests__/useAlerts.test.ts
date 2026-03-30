import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useAlerts } from "../hooks/useAlerts";
import type { AlertRule } from "../types/alerts";
import type { TelemetryValue } from "../types/telemetry";

describe("useAlerts MQTT publishing", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const rule: AlertRule = {
    id: "test_rule",
    name: "Test Alert",
    metric: "COOLANT_TEMP",
    enabled: true,
    condition: { type: "threshold", op: "gt", value: 100 },
    severity: "critical",
    cooldownMs: 5000,
  };

  const makeTv = (value: number): TelemetryValue => ({
    raw: String(value),
    value,
    timestamp: Date.now(),
    min: value,
    max: value,
    peak: value,
    peakTimestamp: Date.now(),
  });

  it("calls publish when an alert fires", () => {
    const publish = vi.fn();
    const metrics = new Map<string, TelemetryValue>([
      ["COOLANT_TEMP", makeTv(120)],
    ]);

    renderHook(() => useAlerts([rule], metrics, publish, "lemons/"));

    act(() => { vi.advanceTimersByTime(1100); });

    expect(publish).toHaveBeenCalledWith(
      "lemons/alerts/critical",
      expect.stringContaining('"ruleId":"test_rule"'),
    );
  });

  it("alerts still fire locally when no publish function is provided", () => {
    const metrics = new Map<string, TelemetryValue>([
      ["COOLANT_TEMP", makeTv(120)],
    ]);

    const { result } = renderHook(() => useAlerts([rule], metrics));

    act(() => { vi.advanceTimersByTime(1100); });

    // Alert fires locally even without MQTT publish
    expect(result.current.alerts.length).toBe(1);
    expect(result.current.alerts[0].ruleId).toBe("test_rule");
  });

  it("publishes correct JSON payload shape", () => {
    const publish = vi.fn();
    const metrics = new Map<string, TelemetryValue>([
      ["COOLANT_TEMP", makeTv(120)],
    ]);

    renderHook(() => useAlerts([rule], metrics, publish, "lemons/"));
    act(() => { vi.advanceTimersByTime(1100); });

    expect(publish).toHaveBeenCalledTimes(1);
    const [topic, payload] = publish.mock.calls[0];
    expect(topic).toBe("lemons/alerts/critical");
    const parsed = JSON.parse(payload);
    expect(parsed).toMatchObject({
      ruleId: "test_rule",
      name: "Test Alert",
      severity: "critical",
    });
    expect(typeof parsed.value).toBe("number");
    expect(typeof parsed.timestamp).toBe("number");
    expect(typeof parsed.message).toBe("string");
  });
});
