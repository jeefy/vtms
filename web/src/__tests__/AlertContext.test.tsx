import { describe, it, expect, vi, afterEach } from "vitest";
import { render } from "@testing-library/react";
import { MqttProvider } from "../contexts/MqttContext";
import { TelemetryProvider } from "../contexts/TelemetryContext";
import { AlertProvider, useAlertContext } from "../contexts/AlertContext";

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

describe("AlertContext", () => {
  it("throws when useAlertContext is used outside provider", () => {
    function Bad() {
      useAlertContext();
      return null;
    }
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Bad />)).toThrow(
      "useAlertContext must be used within an AlertProvider",
    );
    consoleSpy.mockRestore();
  });

  it("provides alert values inside provider with no rules", () => {
    let contextValue: ReturnType<typeof useAlertContext> | null = null;

    function Consumer() {
      contextValue = useAlertContext();
      return null;
    }

    render(
      <MqttProvider brokerUrl="ws://test:9001" topicPrefix="test/">
        <TelemetryProvider topicPrefix="test/">
          <AlertProvider rules={[]} topicPrefix="test/">
            <Consumer />
          </AlertProvider>
        </TelemetryProvider>
      </MqttProvider>,
    );

    expect(contextValue).not.toBeNull();
    expect(contextValue!.alerts).toEqual([]);
    expect(contextValue!.toasts).toEqual([]);
    expect(typeof contextValue!.acknowledgeAlert).toBe("function");
    expect(typeof contextValue!.dismissToast).toBe("function");
    expect(typeof contextValue!.clearAlerts).toBe("function");
  });
});
