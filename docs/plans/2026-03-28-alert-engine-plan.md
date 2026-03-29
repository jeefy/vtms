# Telemetry Alert Engine — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a configurable alert rule engine that evaluates conditions against the live MQTT telemetry stream and fires alerts with toast notifications and a scrollable history panel.

**Architecture:** Alert rules are stored in the config alongside gauges. A `useAlerts` hook in the web app evaluates rules against the metrics map from `useTelemetry`, maintaining a rolling window of recent values per metric for rate-of-change and session-relative calculations. Fired alerts are displayed as toasts and logged to an AlertPanel.

**Tech Stack:** React 19 + TypeScript + Vite (existing), Vitest for unit tests, existing config store pattern.

---

## Phase 1: Types & Pure Logic

### Task 1.1: Create Alert Types

**Files:**
- Create: `web/src/types/alerts.ts`

The type definitions for alert rules, conditions, and fired alerts.

```typescript
/** Comparison operators for threshold conditions */
export type ComparisonOp = "gt" | "lt" | "gte" | "lte";

/** A threshold condition: fires when value crosses a static threshold */
export interface ThresholdCondition {
  type: "threshold";
  op: ComparisonOp;
  value: number;
}

/** A rate-of-change condition: fires when value changes faster than perSecond */
export interface RateCondition {
  type: "rate";
  op: "gt" | "lt";
  perSecond: number;
}

/** A session-relative condition: fires when value deviates from session average by percent */
export interface SessionRelativeCondition {
  type: "session_relative";
  op: "gt" | "lt";
  percent: number;
}

export type AlertCondition =
  | ThresholdCondition
  | RateCondition
  | SessionRelativeCondition;

export type AlertSeverity = "info" | "warning" | "critical";

/** A configured alert rule */
export interface AlertRule {
  id: string;
  name: string;
  metric: string;          // topic suffix e.g. "COOLANT_TEMP"
  enabled: boolean;
  condition: AlertCondition;
  severity: AlertSeverity;
  cooldownMs: number;
  message?: string;
}

/** A fired alert instance */
export interface FiredAlert {
  id: string;              // unique instance id
  ruleId: string;
  ruleName: string;
  severity: AlertSeverity;
  message: string;
  value: number;
  timestamp: number;
  acknowledged: boolean;
}
```

**Commit:** `feat(web): add alert type definitions`

---

### Task 1.2: Create Alert Evaluation Engine (Pure Functions)

**Files:**
- Create: `web/src/lib/alert-engine.ts`
- Create: `web/src/__tests__/alertEngine.test.ts`

**Step 1: Write the failing tests**

```typescript
// web/src/__tests__/alertEngine.test.ts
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
  it("fires when value >= threshold", () => {
    expect(evaluateThreshold(110, { type: "threshold", op: "gte", value: 110 })).toBe(true);
  });
  it("fires when value <= threshold", () => {
    expect(evaluateThreshold(110, { type: "threshold", op: "lte", value: 110 })).toBe(true);
  });
});

describe("evaluateRate", () => {
  it("fires when rate of change exceeds perSecond", () => {
    // 10 degrees over 2 seconds = 5 deg/s, threshold 3 deg/s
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
});

describe("evaluateSessionRelative", () => {
  it("fires when value is above session average by percent", () => {
    // avg = 100, value = 115, threshold = 10% → fires
    const samples = [
      { value: 90, timestamp: 0 },
      { value: 100, timestamp: 1000 },
      { value: 110, timestamp: 2000 },
      { value: 115, timestamp: 3000 },
    ];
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
    expect(
      evaluateSessionRelative(105, samples, {
        type: "session_relative",
        op: "gt",
        percent: 10,
      }),
    ).toBe(false);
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
});
```

**Step 2: Run tests to verify they fail**

Run: `pnpm --filter web test:unit -- --reporter=verbose src/__tests__/alertEngine.test.ts`
Expected: FAIL — module not found

**Step 3: Write the implementation**

```typescript
// web/src/lib/alert-engine.ts
import type {
  ThresholdCondition,
  RateCondition,
  SessionRelativeCondition,
  AlertCondition,
} from "../types/alerts";

export interface TimestampedValue {
  value: number;
  timestamp: number;
}

export function evaluateThreshold(
  value: number,
  condition: ThresholdCondition,
): boolean {
  switch (condition.op) {
    case "gt":  return value > condition.value;
    case "lt":  return value < condition.value;
    case "gte": return value >= condition.value;
    case "lte": return value <= condition.value;
  }
}

export function evaluateRate(
  samples: TimestampedValue[],
  condition: RateCondition,
): boolean {
  if (samples.length < 2) return false;
  const first = samples[0];
  const last = samples[samples.length - 1];
  const durationSec = (last.timestamp - first.timestamp) / 1000;
  if (durationSec <= 0) return false;
  const rate = (last.value - first.value) / durationSec;
  switch (condition.op) {
    case "gt": return rate > condition.perSecond;
    case "lt": return rate < condition.perSecond;
  }
}

export function evaluateSessionRelative(
  currentValue: number,
  samples: TimestampedValue[],
  condition: SessionRelativeCondition,
): boolean {
  if (samples.length === 0) return false;
  const sum = samples.reduce((acc, s) => acc + s.value, 0);
  const avg = sum / samples.length;
  if (avg === 0) return false;
  const deviationPercent = ((currentValue - avg) / Math.abs(avg)) * 100;
  switch (condition.op) {
    case "gt": return deviationPercent > condition.percent;
    case "lt": return deviationPercent < -condition.percent;
  }
}

export function evaluateCondition(
  currentValue: number,
  samples: TimestampedValue[],
  condition: AlertCondition,
): boolean {
  switch (condition.type) {
    case "threshold":
      return evaluateThreshold(currentValue, condition);
    case "rate":
      return evaluateRate(samples, condition);
    case "session_relative":
      return evaluateSessionRelative(currentValue, samples, condition);
  }
}
```

**Step 4: Run tests to verify they pass**

Run: `pnpm --filter web test:unit -- --reporter=verbose src/__tests__/alertEngine.test.ts`
Expected: ALL PASS

**Commit:** `feat(web): add alert evaluation engine with tests`

---

## Phase 2: Config Integration

### Task 2.1: Add Alert Rules to Config Types

**Files:**
- Modify: `web/src/types/config.ts` — add `alerts?: AlertRule[]` to `AppConfig`
- Modify: `server/src/config-store.ts` — add `alerts?: AlertRule[]` to `AppConfig`, add to default config, add validation

Add to `AppConfig` in both files:
```typescript
alerts?: AlertRule[];
```

Default alert rules in server config-store:
```typescript
alerts: [
  {
    id: "coolant_warn",
    name: "Coolant Temp Warning",
    metric: "COOLANT_TEMP",
    enabled: true,
    condition: { type: "threshold", op: "gt", value: 110 },
    severity: "warning",
    cooldownMs: 30000,
  },
  {
    id: "coolant_crit",
    name: "Coolant Temp Critical",
    metric: "COOLANT_TEMP",
    enabled: true,
    condition: { type: "threshold", op: "gt", value: 120 },
    severity: "critical",
    cooldownMs: 15000,
  },
  {
    id: "oil_temp_warn",
    name: "Oil Temp Warning",
    metric: "OIL_TEMP",
    enabled: true,
    condition: { type: "threshold", op: "gt", value: 130 },
    severity: "warning",
    cooldownMs: 30000,
  },
  {
    id: "coolant_rising",
    name: "Coolant Rising Fast",
    metric: "COOLANT_TEMP",
    enabled: true,
    condition: { type: "rate", op: "gt", perSecond: 0.5 },
    severity: "warning",
    cooldownMs: 60000,
    message: "Coolant temp rising rapidly",
  },
],
```

**Commit:** `feat(config): add alert rules to app config with defaults`

---

## Phase 3: Alert Hook

### Task 3.1: Create useAlerts Hook

**Files:**
- Create: `web/src/hooks/useAlerts.ts`

```typescript
import { useState, useRef, useCallback, useEffect } from "react";
import type { TelemetryValue } from "../types/telemetry";
import type { AlertRule, FiredAlert } from "../types/alerts";
import { evaluateCondition, type TimestampedValue } from "../lib/alert-engine";

/** How long to keep samples in the rolling window (ms) */
const WINDOW_MS = 60_000;
/** How often to evaluate alert rules (ms) */
const EVAL_INTERVAL_MS = 1_000;
/** Maximum number of fired alerts to keep in history */
const MAX_HISTORY = 100;

export function useAlerts(
  rules: AlertRule[],
  metrics: Map<string, TelemetryValue>,
) {
  const [alerts, setAlerts] = useState<FiredAlert[]>([]);
  const [toasts, setToasts] = useState<FiredAlert[]>([]);

  // Rolling window of samples per metric
  const windowsRef = useRef<Map<string, TimestampedValue[]>>(new Map());
  // Last fire time per rule (for cooldown)
  const lastFiredRef = useRef<Map<string, number>>(new Map());
  // Keep latest metrics ref to avoid re-creating interval
  const metricsRef = useRef(metrics);
  metricsRef.current = metrics;
  const rulesRef = useRef(rules);
  rulesRef.current = rules;

  // Update rolling windows whenever metrics change
  useEffect(() => {
    const now = Date.now();
    for (const [key, tv] of metrics) {
      if (isNaN(tv.value)) continue;
      const window = windowsRef.current.get(key) ?? [];
      window.push({ value: tv.value, timestamp: now });
      // Trim old samples
      const cutoff = now - WINDOW_MS;
      const trimmed = window.filter((s) => s.timestamp >= cutoff);
      windowsRef.current.set(key, trimmed);
    }
  }, [metrics]);

  // Periodic evaluation
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      const currentRules = rulesRef.current;
      const currentMetrics = metricsRef.current;

      for (const rule of currentRules) {
        if (!rule.enabled) continue;

        const tv = currentMetrics.get(rule.metric);
        if (!tv || isNaN(tv.value)) continue;

        // Check cooldown
        const lastFired = lastFiredRef.current.get(rule.id) ?? 0;
        if (now - lastFired < rule.cooldownMs) continue;

        const samples = windowsRef.current.get(rule.metric) ?? [];
        const fired = evaluateCondition(tv.value, samples, rule.condition);

        if (fired) {
          lastFiredRef.current.set(rule.id, now);
          const alert: FiredAlert = {
            id: `${rule.id}-${now}`,
            ruleId: rule.id,
            ruleName: rule.name,
            severity: rule.severity,
            message:
              rule.message ??
              `${rule.name}: ${tv.value.toFixed(1)} (${rule.condition.type} ${rule.condition.op})`,
            value: tv.value,
            timestamp: now,
            acknowledged: false,
          };

          setAlerts((prev) => {
            const next = [alert, ...prev];
            return next.length > MAX_HISTORY
              ? next.slice(0, MAX_HISTORY)
              : next;
          });
          setToasts((prev) => [alert, ...prev]);
        }
      }
    }, EVAL_INTERVAL_MS);

    return () => clearInterval(timer);
  }, []);

  const acknowledgeAlert = useCallback((alertId: string) => {
    setAlerts((prev) =>
      prev.map((a) => (a.id === alertId ? { ...a, acknowledged: true } : a)),
    );
  }, []);

  const dismissToast = useCallback((alertId: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== alertId));
  }, []);

  const clearAlerts = useCallback(() => {
    setAlerts([]);
  }, []);

  return {
    alerts,
    toasts,
    acknowledgeAlert,
    dismissToast,
    clearAlerts,
  };
}
```

**Commit:** `feat(web): add useAlerts hook with rolling window evaluation`

---

## Phase 4: UI Components

### Task 4.1: Create AlertPanel Component

**Files:**
- Create: `web/src/components/AlertPanel.tsx`

The alert history panel + toast overlay. Shows scrollable list of fired alerts with severity badges and timestamps.

```typescript
import type { FiredAlert } from "../types/alerts";

interface AlertPanelProps {
  alerts: FiredAlert[];
  onAcknowledge: (id: string) => void;
  onClear: () => void;
}

const SEVERITY_COLORS: Record<string, string> = {
  info: "#60a5fa",
  warning: "#facc15",
  critical: "#ef4444",
};

function formatTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function AlertPanel({ alerts, onAcknowledge, onClear }: AlertPanelProps) {
  if (alerts.length === 0) {
    return (
      <div className="alert-panel">
        <div className="alert-panel__header">
          <span className="alert-panel__title">Alerts</span>
        </div>
        <p className="alert-panel__empty">No alerts</p>
      </div>
    );
  }

  return (
    <div className="alert-panel">
      <div className="alert-panel__header">
        <span className="alert-panel__title">Alerts ({alerts.length})</span>
        <button className="alert-panel__clear-btn" onClick={onClear}>
          Clear
        </button>
      </div>
      <div className="alert-panel__list">
        {alerts.map((alert) => (
          <div
            key={alert.id}
            className={`alert-panel__item ${alert.acknowledged ? "alert-panel__item--ack" : ""}`}
            onClick={() => onAcknowledge(alert.id)}
          >
            <span
              className="alert-panel__severity"
              style={{ backgroundColor: SEVERITY_COLORS[alert.severity] }}
            >
              {alert.severity.charAt(0).toUpperCase()}
            </span>
            <span className="alert-panel__message">{alert.message}</span>
            <span className="alert-panel__time">{formatTime(alert.timestamp)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
```

**Commit:** `feat(web): add AlertPanel component`

---

### Task 4.2: Create AlertToast Component

**Files:**
- Create: `web/src/components/AlertToast.tsx`

Floating toast notifications that auto-dismiss after 8 seconds.

```typescript
import { useEffect } from "react";
import type { FiredAlert } from "../types/alerts";

interface AlertToastProps {
  toasts: FiredAlert[];
  onDismiss: (id: string) => void;
}

const SEVERITY_COLORS: Record<string, string> = {
  info: "#60a5fa",
  warning: "#facc15",
  critical: "#ef4444",
};

const AUTO_DISMISS_MS = 8_000;

export function AlertToast({ toasts, onDismiss }: AlertToastProps) {
  // Auto-dismiss toasts
  useEffect(() => {
    if (toasts.length === 0) return;
    const oldest = toasts[toasts.length - 1];
    const age = Date.now() - oldest.timestamp;
    const remaining = Math.max(AUTO_DISMISS_MS - age, 100);
    const timer = setTimeout(() => onDismiss(oldest.id), remaining);
    return () => clearTimeout(timer);
  }, [toasts, onDismiss]);

  if (toasts.length === 0) return null;

  return (
    <div className="alert-toast-container">
      {toasts.slice(0, 5).map((toast) => (
        <div
          key={toast.id}
          className={`alert-toast alert-toast--${toast.severity}`}
          style={{ borderLeftColor: SEVERITY_COLORS[toast.severity] }}
          onClick={() => onDismiss(toast.id)}
        >
          <span className="alert-toast__message">{toast.message}</span>
          <span className="alert-toast__value">{toast.value.toFixed(1)}</span>
        </div>
      ))}
    </div>
  );
}
```

**Commit:** `feat(web): add AlertToast component`

---

## Phase 5: Integration

### Task 5.1: Wire Alert Engine into App

**Files:**
- Modify: `web/src/components/Layout.tsx` — add `alerts` prop
- Modify: `web/src/App.tsx` — import/use `useAlerts`, pass to Layout and AlertToast

In Layout, add an `alerts?: ReactNode` prop and render it in the bottom panels section.

In App, wire it up:
```typescript
import { useAlerts } from "./hooks/useAlerts";
import { AlertPanel } from "./components/AlertPanel";
import { AlertToast } from "./components/AlertToast";

// Inside AppContent:
const { alerts, toasts, acknowledgeAlert, dismissToast, clearAlerts } =
  useAlerts(config.alerts ?? [], metrics);
```

Pass `<AlertPanel>` to Layout and render `<AlertToast>` as a floating overlay.

**Commit:** `feat(web): integrate alert engine into dashboard`

---

### Task 5.2: Add Alert Panel CSS

**Files:**
- Modify: `web/src/App.css` — add styles for alert-panel, alert-toast

Styles for the alert panel (scrollable list, severity badges) and toast container (fixed position, top-right, fade-in animation).

**Commit:** `style(web): add alert panel and toast styles`

---

### Task 5.3: Build & Verify

Run the full build and test suite:

```bash
pnpm --filter web test:unit
pnpm --filter web build
pnpm --filter server build
```

All must pass.

**Commit:** (no commit — verification only)
