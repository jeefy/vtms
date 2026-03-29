import { useState, useCallback } from "react";
import type { StrategyState, StrategyConfig, PitWindowStatus } from "../types/strategy";

interface StrategyPanelProps {
  state: StrategyState;
  onStartRace: () => void;
  onReset: () => void;
  onAddFuel: (gallons: number) => void;
  onUpdateConfig: (patch: Partial<StrategyConfig>) => void;
}

const STATUS_COLORS: Record<PitWindowStatus, string> = {
  green: "#22c55e",
  yellow: "#eab308",
  red: "#ef4444",
};

function formatTime(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatDuration(ms: number): string {
  const min = Math.floor(ms / 60000);
  const sec = Math.floor((ms % 60000) / 1000);
  return `${min}m ${sec}s`;
}

export function StrategyPanel({
  state,
  onStartRace,
  onReset,
  onAddFuel,
  onUpdateConfig,
}: StrategyPanelProps) {
  const [fuelInput, setFuelInput] = useState("");
  const [configOpen, setConfigOpen] = useState(false);

  const handleAddFuel = useCallback(() => {
    const val = parseFloat(fuelInput);
    if (!isNaN(val) && val > 0) {
      onAddFuel(val);
      setFuelInput("");
    }
  }, [fuelInput, onAddFuel]);

  // ── Not started state ──
  if (!state.active) {
    return (
      <div className="strategy-panel">
        <div className="strategy-panel__header">
          <span className="strategy-panel__title">Strategy</span>
          <button className="strategy-panel__config-btn" onClick={() => setConfigOpen(!configOpen)}>
            Config
          </button>
        </div>
        {configOpen && (
          <div className="strategy-panel__config">
            <label>
              Race duration (hours):
              <input
                type="number"
                value={state.config.raceDurationMs / 3600000}
                onChange={(e) => onUpdateConfig({ raceDurationMs: parseFloat(e.target.value) * 3600000 })}
                min={0.5}
                step={0.5}
              />
            </label>
            <label>
              Tank capacity (gal):
              <input
                type="number"
                value={state.config.tankCapacityGal}
                onChange={(e) => onUpdateConfig({ tankCapacityGal: parseFloat(e.target.value) })}
                min={1}
                step={0.5}
              />
            </label>
            <label>
              Pit cost (min):
              <input
                type="number"
                value={state.config.pitCostMs / 60000}
                onChange={(e) => onUpdateConfig({ pitCostMs: parseFloat(e.target.value) * 60000 })}
                min={1}
                step={0.5}
              />
            </label>
          </div>
        )}
        <div className="strategy-panel__start">
          <div className="strategy-panel__fuel-entry">
            <input
              type="number"
              placeholder="Starting fuel (gal)"
              value={fuelInput}
              onChange={(e) => setFuelInput(e.target.value)}
              min={0}
              step={0.1}
            />
            <button onClick={handleAddFuel} disabled={!fuelInput}>Set</button>
          </div>
          <button className="strategy-panel__start-btn" onClick={onStartRace}>
            Start Race
          </button>
        </div>
      </div>
    );
  }

  // ── Active race state ──
  const { fuel, pitWindow, stints, pitStops, inPits, raceElapsedMs, currentStint } = state;

  return (
    <div className="strategy-panel">
      <div className="strategy-panel__header">
        <span className="strategy-panel__title">
          Strategy
          {inPits && <span className="strategy-panel__pit-badge">IN PITS</span>}
        </span>
        <span className="strategy-panel__race-clock">
          {formatTime(raceElapsedMs)} / {formatTime(state.config.raceDurationMs)}
        </span>
        <button className="strategy-panel__reset-btn" onClick={onReset}>Reset</button>
      </div>

      <div className="strategy-panel__body">
        {/* Pit Window Status */}
        <div
          className="strategy-panel__pit-window"
          style={{ borderLeftColor: STATUS_COLORS[pitWindow.status] }}
        >
          <div
            className="strategy-panel__pit-status"
            style={{ color: STATUS_COLORS[pitWindow.status] }}
          >
            {pitWindow.status.toUpperCase()}
          </div>
          <div className="strategy-panel__pit-rec">{pitWindow.recommendation}</div>
        </div>

        {/* Fuel */}
        <div className="strategy-panel__fuel">
          <div className="strategy-panel__fuel-level">
            <span className="strategy-panel__label">Fuel</span>
            <span className="strategy-panel__value">
              {fuel.currentLevel.toFixed(1)} gal
            </span>
            <span className="strategy-panel__source">({fuel.source})</span>
          </div>
          <div className="strategy-panel__fuel-stats">
            <span>{fuel.consumptionPerLap.toFixed(2)} gal/lap</span>
            <span>{fuel.lapsRemaining === Infinity ? "--" : fuel.lapsRemaining} laps left</span>
          </div>
          <div className="strategy-panel__fuel-entry">
            <input
              type="number"
              placeholder="Manual fuel (gal)"
              value={fuelInput}
              onChange={(e) => setFuelInput(e.target.value)}
              min={0}
              step={0.1}
            />
            <button onClick={handleAddFuel} disabled={!fuelInput}>Set</button>
          </div>
        </div>

        {/* Current Stint */}
        {currentStint && (
          <div className="strategy-panel__stint">
            <span className="strategy-panel__label">
              Stint {currentStint.number}
              {currentStint.driverName && ` — ${currentStint.driverName}`}
            </span>
            <span>{currentStint.laps.length} laps</span>
            {currentStint.degradation && currentStint.degradation.sampleSize >= 3 && (
              <span className="strategy-panel__deg">
                Deg: {currentStint.degradation.slopeMs > 0 ? "+" : ""}
                {(currentStint.degradation.slopeMs / 1000).toFixed(2)}s/lap
                (R²={currentStint.degradation.rSquared.toFixed(2)})
              </span>
            )}
          </div>
        )}

        {/* Stint & Pit Summary */}
        <div className="strategy-panel__summary">
          <span>{stints.length} stint{stints.length !== 1 ? "s" : ""}</span>
          <span>{pitStops.length} pit{pitStops.length !== 1 ? "s" : ""}</span>
          {pitStops.length > 0 && (
            <span>
              Avg pit: {formatDuration(
                pitStops
                  .filter((p) => p.durationMs !== null)
                  .reduce((s, p) => s + p.durationMs!, 0) /
                  Math.max(1, pitStops.filter((p) => p.durationMs !== null).length)
              )}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
