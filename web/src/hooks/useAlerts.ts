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
              `${rule.name}: ${tv.value.toFixed(1)}`,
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
