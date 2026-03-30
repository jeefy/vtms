import type { MqttConnectionStatus, DtcEntry } from "../types/telemetry";
import type { SDRStatus } from "../types/sdr";
import type { Event } from "../types/event";

interface StatusBarProps {
  connectionStatus: MqttConnectionStatus;
  hasGpsFix: boolean;
  dtcs: DtcEntry[];
  sdrStatus: SDRStatus;
  onOpenSettings: () => void;
  onPitBoard: () => void;
  onEvents: () => void;
  events: Event[];
  activeEventId: number | null;
  onSetActiveEvent: (id: number | null) => void;
}

const statusIndicator: Record<MqttConnectionStatus, { color: string; label: string }> = {
  connected: { color: "#4ade80", label: "MQTT Connected" },
  connecting: { color: "#facc15", label: "MQTT Connecting..." },
  disconnected: { color: "#ef4444", label: "MQTT Disconnected" },
  error: { color: "#ef4444", label: "MQTT Error" },
};

const sdrIndicator: Record<SDRStatus, { color: string; label: string }> = {
  recording: { color: "#4ade80", label: "SDR Recording" },
  reconnecting: { color: "#facc15", label: "SDR Reconnecting" },
  stopped: { color: "#94a3b8", label: "SDR Stopped" },
  offline: { color: "#64748b", label: "SDR Offline" },
};

export function StatusBar({
  connectionStatus,
  hasGpsFix,
  dtcs,
  sdrStatus,
  onOpenSettings,
  onPitBoard,
  onEvents,
  events,
  activeEventId,
  onSetActiveEvent,
}: StatusBarProps) {
  const mqttStatus = statusIndicator[connectionStatus];
  const sdrStat = sdrIndicator[sdrStatus];

  return (
    <div className="status-bar">
      <div className="status-bar-left">
        <span className="status-item">
          <span className="status-dot" style={{ backgroundColor: mqttStatus.color }} />
          {mqttStatus.label}
        </span>
        <span className="status-item">
          <span
            className="status-dot"
            style={{ backgroundColor: hasGpsFix ? "#4ade80" : "#64748b" }}
          />
          {hasGpsFix ? "GPS Fix" : "No GPS"}
        </span>
        <span className="status-item">
          <span className="status-dot" style={{ backgroundColor: sdrStat.color }} />
          {sdrStat.label}
        </span>
      </div>

      <div className="status-bar-center">
        <span className="app-title">VTMS Live</span>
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
      </div>

      <div className="status-bar-right">
        {dtcs.length > 0 && (
          <span className="status-item dtc-alert">
            <span className="status-dot" style={{ backgroundColor: "#ef4444" }} />
            {dtcs.length} DTC{dtcs.length !== 1 ? "s" : ""}:{" "}
            {dtcs.map((d) => d.code).join(", ")}
          </span>
        )}
        <button className="settings-gear-btn" onClick={onEvents} aria-label="Events" title="Events">
          &#9776;
        </button>
        <button className="settings-gear-btn" onClick={onPitBoard} aria-label="Pit board mode" title="Pit Board">
          &#9632;
        </button>
        <button className="settings-gear-btn" onClick={onOpenSettings} aria-label="Open settings" title="Settings">
          &#9881;
        </button>
      </div>
    </div>
  );
}
