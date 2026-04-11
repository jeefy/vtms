import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act } from "@testing-library/react";
import { type ReactNode, useEffect, useState } from "react";
import { MqttProvider, useMqttContext } from "../contexts/MqttContext";

// ---------- mqtt mock ----------
// We mock the mqtt module so no real network connection is created.
// The mock returns an EventEmitter-like client.

type EventCallback = (...args: unknown[]) => void;

interface MockClient {
  on: (event: string, cb: EventCallback) => MockClient;
  subscribe: ReturnType<typeof vi.fn>;
  publish: ReturnType<typeof vi.fn>;
  end: ReturnType<typeof vi.fn>;
  connected: boolean;
  _listeners: Map<string, Set<EventCallback>>;
  _emit: (event: string, ...args: unknown[]) => void;
}

let latestClient: MockClient | null = null;

function createMockClient(): MockClient {
  const listeners = new Map<string, Set<EventCallback>>();
  const client: MockClient = {
    _listeners: listeners,
    on(event: string, cb: EventCallback) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(cb);
      return client;
    },
    subscribe: vi.fn(),
    publish: vi.fn(),
    end: vi.fn(),
    connected: false,
    _emit(event: string, ...args: unknown[]) {
      for (const cb of listeners.get(event) ?? []) {
        cb(...args);
      }
    },
  };
  latestClient = client;
  return client;
}

vi.mock("mqtt", () => ({
  default: {
    connect: vi.fn(() => createMockClient()),
  },
}));

// ---------- helpers ----------

function TestConsumer({ onRender }: { onRender: (ctx: ReturnType<typeof useMqttContext>) => void }) {
  const ctx = useMqttContext();
  // Call onRender whenever the context value changes
  const [, setTick] = useState(0);
  useEffect(() => {
    onRender(ctx);
    setTick((t) => t + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.status]);
  // also call on first render
  onRender(ctx);
  return null;
}

function Wrapper({ children }: { children: ReactNode }) {
  return (
    <MqttProvider brokerUrl="ws://test:9001" topicPrefix="test/">
      {children}
    </MqttProvider>
  );
}

// ---------- tests ----------

describe("MqttContext", () => {
  beforeEach(() => {
    latestClient = null;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("provides initial disconnected/connecting status", () => {
    const statuses: string[] = [];
    render(
      <Wrapper>
        <TestConsumer onRender={(ctx) => statuses.push(ctx.status)} />
      </Wrapper>,
    );
    // The provider sets 'connecting' in the effect, but the first synchronous
    // render may see 'disconnected' or 'connecting' depending on timing.
    // After the effect runs, it should be 'connecting'.
    expect(statuses).toContain("connecting");
  });

  it("transitions to connected when client emits connect", () => {
    const statuses: string[] = [];
    render(
      <Wrapper>
        <TestConsumer onRender={(ctx) => statuses.push(ctx.status)} />
      </Wrapper>,
    );

    act(() => {
      latestClient!.connected = true;
      latestClient!._emit("connect");
    });

    expect(statuses).toContain("connected");
  });

  it("subscribes to topicPrefix# on connect", () => {
    render(
      <Wrapper>
        <TestConsumer onRender={() => {}} />
      </Wrapper>,
    );

    act(() => {
      latestClient!.connected = true;
      latestClient!._emit("connect");
    });

    expect(latestClient!.subscribe).toHaveBeenCalledWith("test/#", { qos: 0 });
  });

  it("subscribe/unsubscribe manages handlers", () => {
    let contextValue: ReturnType<typeof useMqttContext> | null = null;
    render(
      <Wrapper>
        <TestConsumer onRender={(ctx) => { contextValue = ctx; }} />
      </Wrapper>,
    );

    const handler1 = vi.fn();
    const handler2 = vi.fn();

    let unsub1: () => void;
    let unsub2: () => void;
    act(() => {
      unsub1 = contextValue!.subscribe(handler1);
      unsub2 = contextValue!.subscribe(handler2);
    });

    // Simulate a message
    act(() => {
      latestClient!._emit("message", "test/RPM", Buffer.from("3500"));
    });

    expect(handler1).toHaveBeenCalledWith("test/RPM", "3500");
    expect(handler2).toHaveBeenCalledWith("test/RPM", "3500");

    // Unsubscribe handler1
    act(() => {
      unsub1!();
    });

    handler1.mockClear();
    handler2.mockClear();

    act(() => {
      latestClient!._emit("message", "test/SPEED", Buffer.from("60"));
    });

    expect(handler1).not.toHaveBeenCalled();
    expect(handler2).toHaveBeenCalledWith("test/SPEED", "60");

    // Cleanup
    act(() => {
      unsub2!();
    });
  });

  it("publish delegates to client when connected", () => {
    let contextValue: ReturnType<typeof useMqttContext> | null = null;
    render(
      <Wrapper>
        <TestConsumer onRender={(ctx) => { contextValue = ctx; }} />
      </Wrapper>,
    );

    // Not connected yet
    let result: boolean = false;
    act(() => {
      result = contextValue!.publish("test/foo", "bar");
    });
    expect(result).toBe(false);

    // Connect
    act(() => {
      latestClient!.connected = true;
      latestClient!._emit("connect");
    });

    act(() => {
      result = contextValue!.publish("test/foo", "bar");
    });
    expect(result).toBe(true);
    expect(latestClient!.publish).toHaveBeenCalledWith("test/foo", "bar");
  });

  it("cleans up client on unmount", () => {
    const { unmount } = render(
      <Wrapper>
        <TestConsumer onRender={() => {}} />
      </Wrapper>,
    );

    const client = latestClient!;
    unmount();
    expect(client.end).toHaveBeenCalledWith(true);
  });

  it("throws when useMqttContext is used outside provider", () => {
    function Bad() {
      useMqttContext();
      return null;
    }

    // Suppress React error boundary console output
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Bad />)).toThrow(
      "useMqttContext must be used within an <MqttProvider>",
    );
    consoleSpy.mockRestore();
  });
});
