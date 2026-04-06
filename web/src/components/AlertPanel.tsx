import type { FiredAlert } from "../types/alerts";

interface AlertPanelProps {
  alerts: FiredAlert[];
  onAcknowledge: (id: string) => void;
  onClear: () => void;
}

const SEVERITY_COLORS: Record<string, string> = {
  info: "#60a5fa",
  warning: "#fbbf24",
  critical: "#f87171",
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
