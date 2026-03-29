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
