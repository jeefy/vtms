import { useState, useEffect } from "react";
import type { Lap } from "../types/lap";
import type { StrategyState, RefuelEvent } from "../types/strategy";
import type { FiredAlert } from "../types/alerts";

const API = import.meta.env.VITE_GOPRO_API_URL ?? "";

interface PitBoardViewProps {
  lapTimer: {
    currentLapNumber: number;
    currentLapTime: number;
    laps: Lap[];
  };
  strategy: StrategyState;
  alerts: FiredAlert[];
  sessionId: number | null;
  onExit: () => void;
}

function formatLapTime(ms: number): string {
  if (ms <= 0) return "0:00.0";
  const minutes = Math.floor(ms / 60000);
  const seconds = Math.floor((ms % 60000) / 1000);
  const tenths = Math.floor((ms % 1000) / 100);
  return `${minutes}:${seconds.toString().padStart(2, "0")}.${tenths}`;
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function PitBoardView({ lapTimer, strategy, alerts, sessionId, onExit }: PitBoardViewProps) {
  const [alertIndex, setAlertIndex] = useState(0);
  const [refuels, setRefuels] = useState<RefuelEvent[]>([]);
  const unacknowledged = alerts.filter((a) => !a.acknowledged);

  useEffect(() => {
    if (!sessionId) return;
    const fetchRefuels = async () => {
      try {
        const res = await fetch(`${API}/api/sessions/${sessionId}/refuels`);
        if (res.ok) {
          const data = await res.json();
          setRefuels(data.refuels);
        }
      } catch {
        // ignore fetch errors
      }
    };
    fetchRefuels();
    const interval = setInterval(fetchRefuels, 30000);
    return () => clearInterval(interval);
  }, [sessionId]);

  useEffect(() => {
    if (unacknowledged.length <= 1) return;
    const interval = setInterval(() => {
      setAlertIndex((i) => (i + 1) % unacknowledged.length);
    }, 3000);
    return () => clearInterval(interval);
  }, [unacknowledged.length]);

  const activeAlert = unacknowledged.length > 0
    ? unacknowledged[alertIndex % unacknowledged.length]
    : null;

  const fuelDanger = strategy.fuel.lapsRemaining < 3 && strategy.fuel.lapsRemaining !== Infinity;

  const handlePopOut = () => {
    window.open(
      `${window.location.origin}${window.location.pathname}?pitboard=1`,
      "_blank",
      "width=1200,height=800",
    );
  };

  return (
    <div className="pitboard">
      <div className="pitboard-controls">
        <button className="pitboard-btn" onClick={handlePopOut} title="Open in new window">
          Pop Out
        </button>
        <button className="pitboard-btn" onClick={onExit} title="Return to dashboard">
          Exit
        </button>
      </div>

      <div className="pitboard-grid">
        <div className={`pitboard-cell pitboard-fuel${fuelDanger ? " pitboard-danger" : ""}`}>
          <span className="pitboard-label">FUEL</span>
          <span className="pitboard-value">
            {strategy.fuel.currentLevel.toFixed(1)} gal
          </span>
          <span className="pitboard-sub">
            {strategy.fuel.lapsRemaining === Infinity
              ? "— laps"
              : `${Math.floor(strategy.fuel.lapsRemaining)} laps rem`}
          </span>
        </div>

        <div
          className={`pitboard-cell pitboard-alerts${
            activeAlert?.severity === "critical" ? " pitboard-alert-critical" : ""
          }${activeAlert?.severity === "warning" ? " pitboard-alert-warning" : ""}`}
        >
          <span className="pitboard-label">
            ALERTS{unacknowledged.length > 1 ? ` (${alertIndex + 1}/${unacknowledged.length})` : ""}
          </span>
          <span className="pitboard-value">
            {activeAlert ? activeAlert.message : "None"}
          </span>
          <span className="pitboard-sub">
            {activeAlert ? activeAlert.severity.toUpperCase() : "All clear"}
          </span>
        </div>

        <div className="pitboard-cell pitboard-lap">
          <span className="pitboard-label">CURRENT LAP</span>
          <span className="pitboard-value pitboard-mono">
            {formatLapTime(lapTimer.currentLapTime)}
          </span>
          <span className="pitboard-sub">Lap #{lapTimer.currentLapNumber || "—"}</span>
        </div>

        <div className="pitboard-cell pitboard-total">
          <span className="pitboard-label">TOTAL LAPS</span>
          <span className="pitboard-value">{lapTimer.laps.length}</span>
          <span className="pitboard-sub">&nbsp;</span>
        </div>

        {refuels.length > 0 && (
          <div className="pitboard-cell pitboard-refuels">
            <span className="pitboard-label">REFUELS ({refuels.length})</span>
            <div className="pitboard-refuel-list">
              {refuels.map((r) => (
                <div key={r.id} className="pitboard-refuel-item">
                  {formatTime(r.detected_at)}: {r.fuel_start.toFixed(0)}% → {r.fuel_end.toFixed(0)}%
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
