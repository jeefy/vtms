import type { StrategyState } from "../types/strategy";

interface StrategyPanelProps {
  state: StrategyState;
  onStart: () => void;
  onReset: () => void;
}

export function StrategyPanel({ state, onStart, onReset }: StrategyPanelProps) {
  if (!state.active) {
    return (
      <div className="strategy-panel">
        <div className="strategy-panel__header">
          <span className="strategy-panel__title">Strategy</span>
        </div>
        <div className="strategy-panel__start">
          <button className="strategy-panel__start-btn" onClick={onStart}>
            Start Tracking
          </button>
        </div>
      </div>
    );
  }

  const { fuel } = state;

  return (
    <div className="strategy-panel">
      <div className="strategy-panel__header">
        <span className="strategy-panel__title">Strategy</span>
        <button className="strategy-panel__reset-btn" onClick={onReset}>
          Reset
        </button>
      </div>
      <div className="strategy-panel__body">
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
            <span>
              {fuel.lapsRemaining === Infinity ? "--" : fuel.lapsRemaining} laps left
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
