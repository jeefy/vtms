import type { MqttConnectionStatus, DtcEntry } from "../types/telemetry";
import type { SDRStatus } from "../types/sdr";
import type { Event } from "../types/event";
import { useRoute } from "../contexts/RouterContext";

interface ActiveEventScheduleHint {
  label: string;
  startTime: string;
  endTime: string;
}

interface StatusBarProps {
  connectionStatus: MqttConnectionStatus;
  hasGpsFix: boolean;
  dtcs: DtcEntry[];
  sdrStatus: SDRStatus;
  events: Event[];
  activeEventId: number | null;
  onSetActiveEvent: (id: number | null) => void;
  activeEventScheduleHint?: ActiveEventScheduleHint | null;
  alertCount?: number;
  onToggleAlertDrawer?: () => void;
}

const statusIndicator: Record<MqttConnectionStatus, { color: string; label: string; pulse: boolean }> = {
  connected: { color: "#34d399", label: "MQTT", pulse: false },
  connecting: { color: "#fbbf24", label: "MQTT ...", pulse: true },
  disconnected: { color: "#f87171", label: "MQTT OFF", pulse: false },
  error: { color: "#f87171", label: "MQTT ERR", pulse: true },
};

const sdrIndicator: Record<SDRStatus, { color: string; label: string; pulse: boolean }> = {
  recording: { color: "#34d399", label: "SDR REC", pulse: true },
  reconnecting: { color: "#fbbf24", label: "SDR ...", pulse: true },
  stopped: { color: "#8b95b0", label: "SDR", pulse: false },
  offline: { color: "#5c6784", label: "SDR OFF", pulse: false },
};

export function StatusBar({
  connectionStatus,
  hasGpsFix,
  dtcs,
  sdrStatus,
  events,
  activeEventId,
  onSetActiveEvent,
  activeEventScheduleHint,
  alertCount,
  onToggleAlertDrawer,
}: StatusBarProps) {
  const { navigate } = useRoute();
  const mqttStatus = statusIndicator[connectionStatus];
  const sdrStat = sdrIndicator[sdrStatus];

  return (
    <div className="status-bar">
      <div className="status-bar-left">
        <span className="status-item">
          <span
            className={`status-dot${mqttStatus.pulse ? " status-dot--pulse" : ""}`}
            style={{ backgroundColor: mqttStatus.color, color: mqttStatus.color }}
          />
          {mqttStatus.label}
        </span>
        <span className="status-item">
          <span
            className="status-dot"
            style={{
              backgroundColor: hasGpsFix ? "#34d399" : "#5c6784",
              color: hasGpsFix ? "#34d399" : "#5c6784",
            }}
          />
          {hasGpsFix ? "GPS" : "NO GPS"}
        </span>
        <span className="status-item">
          <span
            className={`status-dot${sdrStat.pulse ? " status-dot--pulse" : ""}`}
            style={{ backgroundColor: sdrStat.color, color: sdrStat.color }}
          />
          {sdrStat.label}
        </span>
      </div>

      <div className="status-bar-center">
        <span className="app-title">VTMS</span>
        {events.length > 0 && (
          <select
            className="active-event-select"
            value={activeEventId ?? ""}
            onChange={(e) =>
              onSetActiveEvent(e.target.value ? parseInt(e.target.value, 10) : null)
            }
          >
            <option value="">No Active Event</option>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.name}
              </option>
            ))}
          </select>
        )}
        {activeEventScheduleHint && (
          <span className="status-item status-item--schedule" title="Current or next schedule block">
            SCH {activeEventScheduleHint.startTime}-{activeEventScheduleHint.endTime} {activeEventScheduleHint.label}
          </span>
        )}
      </div>

      <div className="status-bar-right">
        {dtcs.length > 0 && (
          <span className="status-item dtc-alert">
            <span
              className="status-dot status-dot--pulse"
              style={{ backgroundColor: "#f87171", color: "#f87171" }}
            />
            {dtcs.length} DTC{dtcs.length !== 1 ? "s" : ""}:{" "}
            {dtcs.map((d) => d.code).join(", ")}
          </span>
        )}
        {onToggleAlertDrawer && (
          <button
            className="status-alert-bell"
            onClick={onToggleAlertDrawer}
            aria-label="Toggle alert drawer"
            title="Alert History"
            type="button"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
              <path d="M13.73 21a2 2 0 0 1-3.46 0" />
            </svg>
            {(alertCount ?? 0) > 0 && (
              <span className="status-alert-bell__badge">{alertCount}</span>
            )}
          </button>
        )}
        <button
          className="status-pitboard-btn"
          onClick={() => navigate({ view: "pitboard" })}
          aria-label="Pit board mode"
          title="Pit Board"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="2" y="3" width="20" height="14" rx="2" ry="2" />
            <line x1="8" y1="21" x2="16" y2="21" />
            <line x1="12" y1="17" x2="12" y2="21" />
          </svg>
        </button>
      </div>
    </div>
  );
}
