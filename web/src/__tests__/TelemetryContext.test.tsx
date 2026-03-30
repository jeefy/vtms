import { describe, it, expect, vi, afterEach } from "vitest";
import { render } from "@testing-library/react";
import { TelemetryProvider, useTelemetryContext } from "../contexts/TelemetryContext";
import { MqttProvider } from "../contexts/MqttContext";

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

describe("TelemetryContext", () => {
  it("throws when useTelemetryContext is used outside provider", () => {
    function Bad() {
      useTelemetryContext();
      return null;
    }
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Bad />)).toThrow(
      "useTelemetryContext must be used within a TelemetryProvider",
    );
    consoleSpy.mockRestore();
  });

  it("provides telemetry values inside provider", () => {
    let contextValue: ReturnType<typeof useTelemetryContext> | null = null;

    function Consumer() {
      contextValue = useTelemetryContext();
      return null;
    }

    render(
      <MqttProvider brokerUrl="ws://test:9001" topicPrefix="test/">
        <TelemetryProvider topicPrefix="test/">
          <Consumer />
        </TelemetryProvider>
      </MqttProvider>,
    );

    expect(contextValue).not.toBeNull();
    expect(contextValue!.metrics).toBeInstanceOf(Map);
    expect(contextValue!.gps).toHaveProperty("latitude");
    expect(contextValue!.trail).toEqual([]);
    expect(contextValue!.dtcs).toEqual([]);
    expect(typeof contextValue!.connectionStatus).toBe("string");
    expect(typeof contextValue!.publish).toBe("function");
  });
});
