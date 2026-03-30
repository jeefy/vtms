import { describe, it, expect, vi, afterEach } from "vitest";
import { render } from "@testing-library/react";
import { MqttProvider } from "../contexts/MqttContext";
import { TelemetryProvider } from "../contexts/TelemetryContext";
import { LapTimerProvider, useLapTimerContext } from "../contexts/LapTimerContext";

// Mock mqtt to avoid real connections
vi.mock("mqtt", () => ({
  default: {
    connect: vi.fn(() => ({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn(),
      publish: vi.fn(),
      end: vi.fn(),
      connected: false,
    })),
  },
}));

afterEach(() => {
  vi.restoreAllMocks();
});

describe("LapTimerContext", () => {
  it("throws when useLapTimerContext is used outside provider", () => {
    function Bad() {
      useLapTimerContext();
      return null;
    }
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Bad />)).toThrow(
      "useLapTimerContext must be used within a LapTimerProvider",
    );
    consoleSpy.mockRestore();
  });

  it("provides lap-timer values inside provider", () => {
    let contextValue: ReturnType<typeof useLapTimerContext> | null = null;

    function Consumer() {
      contextValue = useLapTimerContext();
      return null;
    }

    render(
      <MqttProvider brokerUrl="ws://test:9001" topicPrefix="test/">
        <TelemetryProvider topicPrefix="test/">
          <LapTimerProvider finishLine={null}>
            <Consumer />
          </LapTimerProvider>
        </TelemetryProvider>
      </MqttProvider>,
    );

    expect(contextValue).not.toBeNull();
    expect(contextValue!.active).toBe(false);
    expect(contextValue!.currentLapNumber).toBe(0);
    expect(contextValue!.currentLapTime).toBe(0);
    expect(contextValue!.bestLapTime).toBeNull();
    expect(contextValue!.lastDelta).toBeNull();
    expect(contextValue!.laps).toEqual([]);
    expect(typeof contextValue!.reset).toBe("function");
    expect(typeof contextValue!.setActive).toBe("function");
  });
});
