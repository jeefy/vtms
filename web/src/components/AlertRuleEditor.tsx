import type {
  AlertRule,
  AlertCondition,
  AlertSeverity,
  ComparisonOp,
  ThresholdCondition,
  RateCondition,
  SessionRelativeCondition,
} from "../types/alerts";

interface AlertRuleEditorProps {
  rules: AlertRule[];
  onChange: (rules: AlertRule[]) => void;
}

export function AlertRuleEditor({ rules, onChange }: AlertRuleEditorProps) {
  const addRule = () => {
    const id = `alert_${Date.now()}`;
    const newRule: AlertRule = {
      id,
      name: "New Alert",
      metric: "",
      enabled: true,
      condition: { type: "threshold", op: "gt", value: 0 },
      severity: "warning",
      cooldownMs: 30000,
    };
    onChange([...rules, newRule]);
  };

  const removeRule = (index: number) => {
    onChange(rules.filter((_, i) => i !== index));
  };

  const updateRule = (index: number, field: keyof AlertRule, value: unknown) => {
    const updated = [...rules];
    updated[index] = { ...updated[index], [field]: value } as AlertRule;
    onChange(updated);
  };

  const updateCondition = (index: number, condition: AlertCondition) => {
    const updated = [...rules];
    updated[index] = { ...updated[index], condition };
    onChange(updated);
  };

  return (
    <div>
      <p className="settings-calibration-hint">
        Define alert rules that fire when sensor values meet specific conditions.
        Alerts are published to MQTT at <code>{"{prefix}"}alerts/{"{metric}"}</code>.
      </p>
      {rules.map((rule, i) => (
        <div key={rule.id} className="settings-gauge-card">
          <div className="settings-gauge-header">
            <strong>{rule.name || "Untitled"}</strong>
            <div className="settings-gauge-actions">
              <label className="settings-toggle">
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  onChange={(e) => updateRule(i, "enabled", e.target.checked)}
                />
                <span className="settings-toggle-label">
                  {rule.enabled ? "On" : "Off"}
                </span>
              </label>
              <button
                onClick={() => removeRule(i)}
                className="settings-remove-btn"
                aria-label="Remove alert rule"
                title="Remove"
              >
                &times;
              </button>
            </div>
          </div>
          <div className="settings-gauge-fields">
            <label className="settings-field">
              <span>Name</span>
              <input
                type="text"
                value={rule.name}
                onChange={(e) => updateRule(i, "name", e.target.value)}
              />
            </label>
            <label className="settings-field">
              <span>Metric / Topic Suffix</span>
              <input
                type="text"
                value={rule.metric}
                onChange={(e) => updateRule(i, "metric", e.target.value)}
                placeholder="COOLANT_TEMP"
              />
            </label>
            <div className="settings-field-row">
              <label className="settings-field">
                <span>Severity</span>
                <select
                  value={rule.severity}
                  onChange={(e) =>
                    updateRule(i, "severity", e.target.value as AlertSeverity)
                  }
                >
                  <option value="info">Info</option>
                  <option value="warning">Warning</option>
                  <option value="critical">Critical</option>
                </select>
              </label>
              <label className="settings-field">
                <span>Cooldown (seconds)</span>
                <input
                  type="number"
                  min={0}
                  value={rule.cooldownMs / 1000}
                  onChange={(e) =>
                    updateRule(i, "cooldownMs", Number(e.target.value) * 1000)
                  }
                />
              </label>
            </div>
            <label className="settings-field">
              <span>Custom Message (optional)</span>
              <input
                type="text"
                value={rule.message ?? ""}
                onChange={(e) =>
                  updateRule(i, "message", e.target.value || undefined)
                }
                placeholder="Auto-generated if blank"
              />
            </label>
            <fieldset className="settings-condition">
              <legend>Condition</legend>
              <div className="settings-field-row">
                <label className="settings-field">
                  <span>Type</span>
                  <select
                    value={rule.condition.type}
                    onChange={(e) => {
                      const t = e.target.value as AlertCondition["type"];
                      if (t === "threshold") {
                        updateCondition(i, { type: "threshold", op: "gt", value: 0 });
                      } else if (t === "rate") {
                        updateCondition(i, { type: "rate", op: "gt", perSecond: 1 });
                      } else {
                        updateCondition(i, {
                          type: "session_relative",
                          op: "gt",
                          percent: 10,
                        });
                      }
                    }}
                  >
                    <option value="threshold">Threshold</option>
                    <option value="rate">Rate of Change</option>
                    <option value="session_relative">Session Relative</option>
                  </select>
                </label>
                <label className="settings-field">
                  <span>Operator</span>
                  <select
                    value={rule.condition.op}
                    onChange={(e) => {
                      const op = e.target.value as ComparisonOp | "gt" | "lt";
                      updateCondition(i, { ...rule.condition, op } as AlertCondition);
                    }}
                  >
                    {rule.condition.type === "threshold" ? (
                      <>
                        <option value="gt">&gt;</option>
                        <option value="lt">&lt;</option>
                        <option value="gte">&ge;</option>
                        <option value="lte">&le;</option>
                      </>
                    ) : (
                      <>
                        <option value="gt">&gt;</option>
                        <option value="lt">&lt;</option>
                      </>
                    )}
                  </select>
                </label>
                {rule.condition.type === "threshold" && (
                  <label className="settings-field">
                    <span>Value</span>
                    <input
                      type="number"
                      value={rule.condition.value}
                      onChange={(e) =>
                        updateCondition(i, {
                          type: "threshold",
                          op: rule.condition.op as ThresholdCondition["op"],
                          value: Number(e.target.value),
                        })
                      }
                    />
                  </label>
                )}
                {rule.condition.type === "rate" && (
                  <label className="settings-field">
                    <span>Per Second</span>
                    <input
                      type="number"
                      step={0.1}
                      value={rule.condition.perSecond}
                      onChange={(e) =>
                        updateCondition(i, {
                          type: "rate",
                          op: rule.condition.op as RateCondition["op"],
                          perSecond: Number(e.target.value),
                        })
                      }
                    />
                  </label>
                )}
                {rule.condition.type === "session_relative" && (
                  <label className="settings-field">
                    <span>Percent</span>
                    <input
                      type="number"
                      step={0.5}
                      value={rule.condition.percent}
                      onChange={(e) =>
                        updateCondition(i, {
                          type: "session_relative",
                          op: rule.condition.op as SessionRelativeCondition["op"],
                          percent: Number(e.target.value),
                        })
                      }
                    />
                  </label>
                )}
              </div>
            </fieldset>
          </div>
        </div>
      ))}
      <button className="settings-add-btn" onClick={addRule}>
        + Add Alert Rule
      </button>
    </div>
  );
}
