import { useState, useEffect } from "react";
import type { Lap } from "../types/lap";
import type { StrategyState } from "../types/strategy";
import type { FiredAlert } from "../types/alerts";

interface PitBoardViewProps {
  lapTimer: {
    currentLapNumber: number;
    currentLapTime: number;
    laps: Lap[];
  };
  strategy: StrategyState;
  alerts: FiredAlert[];
  onExit: () => void;
}

function formatLapTime(ms: number): string {
  if (ms <= 0) return "0:00.0";
  const minutes = Math.floor(ms / 60000);
  const seconds = Math.floor((ms % 60000) / 1000);
  const tenths = Math.floor((ms % 1000) / 100);
  return `${minutes}:${seconds.toString().padStart(2, "0")}.${tenths}`;
}

export function PitBoardView({ lapTimer, strategy, alerts, onExit }: PitBoardViewProps) {
  // Cycle through multiple active alerts every 3 seconds
  const [alertIndex, setAlertIndex] = useState(0);
  const unacknowledged = alerts.filter((a) => !a.acknowledged);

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

  const pitWindowStatus = strategy.pitWindow.status;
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
        {/* Row 1 */}
        <div className={`pitboard-cell pitboard-pit-window pitboard-pit-${pitWindowStatus}`}>
          <span className="pitboard-label">PIT WINDOW</span>
          <span className="pitboard-value">{pitWindowStatus.toUpperCase()}</span>
          <span className="pitboard-sub">{strategy.pitWindow.recommendation}</span>
        </div>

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

        <div className="pitboard-cell pitboard-stint">
          <span className="pitboard-label">STINT</span>
          <span className="pitboard-value">
            {strategy.currentStint?.driverName ?? "—"}
          </span>
          <span className="pitboard-sub">
            {strategy.currentStint
              ? `Lap ${strategy.currentStint.laps.length} of stint`
              : "No active stint"}
          </span>
        </div>

        {/* Row 2 */}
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
      </div>
    </div>
  );
}
