import type { LapTimerState } from "../types/lap";

interface LapTimerPanelProps {
  state: LapTimerState;
  onReset: () => void;
  onToggleActive: (active: boolean) => void;
  /** Whether a finish line is configured */
  hasFinishLine: boolean;
  /** Open settings panel (used when no finish line is set) */
  onOpenSettings?: () => void;
}

/** Format milliseconds as "M:SS.mmm" */
export function formatLapTime(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const millis = ms % 1000;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}.${String(millis).padStart(3, "0")}`;
}

/** Format delta milliseconds as "+S.mmm" or "-S.mmm" */
export function formatDelta(ms: number): string {
  const sign = ms < 0 ? "-" : "+";
  const abs = Math.abs(ms);
  const totalSeconds = Math.floor(abs / 1000);
  const millis = abs % 1000;
  return `${sign}${totalSeconds}.${String(millis).padStart(3, "0")}`;
}

export function LapTimerPanel({
  state,
  onReset,
  onToggleActive,
  hasFinishLine,
  onOpenSettings,
}: LapTimerPanelProps) {
  if (!hasFinishLine) {
    return (
      <div className="lap-timer__panel">
        <p className="lap-timer__no-line">
          {onOpenSettings ? (
            <button
              className="lap-timer__settings-link"
              onClick={onOpenSettings}
            >
              Set finish line in Settings
            </button>
          ) : (
            "Set finish line in Settings"
          )}
        </p>
      </div>
    );
  }

  const deltaClass =
    state.lastDelta !== null
      ? state.lastDelta < 0
        ? "lap-timer__delta--faster"
        : "lap-timer__delta--slower"
      : "";

  return (
    <div className="lap-timer__panel">
      {/* Current lap time */}
      <div className="lap-timer__current">
        <span className="lap-timer__label">
          Lap {state.currentLapNumber || "—"}
        </span>
        <span className="lap-timer__time">
          {formatLapTime(state.currentLapTime)}
        </span>
      </div>

      {/* Best lap */}
      <div className="lap-timer__best">
        <span className="lap-timer__label">Best</span>
        <span className="lap-timer__time">
          {state.bestLapTime !== null ? formatLapTime(state.bestLapTime) : "—"}
        </span>
      </div>

      {/* Last delta */}
      <div className={`lap-timer__delta ${deltaClass}`}>
        <span className="lap-timer__label">Delta</span>
        <span className="lap-timer__time">
          {state.lastDelta !== null ? formatDelta(state.lastDelta) : "—"}
        </span>
      </div>

      {/* Controls */}
      <div className="lap-timer__controls">
        <button
          className="lap-timer__btn"
          onClick={() => onToggleActive(!state.active)}
        >
          {state.active ? "Stop" : "Start"}
        </button>
        <button className="lap-timer__btn" onClick={onReset}>
          Reset
        </button>
      </div>

      {/* Lap history */}
      {state.laps.length > 0 && (
        <div className="lap-timer__history">
          <table className="lap-timer__table">
            <thead>
              <tr>
                <th>Lap</th>
                <th>Time</th>
                <th>Delta</th>
              </tr>
            </thead>
            <tbody>
              {state.laps.map((lap) => (
                <tr key={lap.number}>
                  <td>{lap.number}</td>
                  <td>{formatLapTime(lap.duration)}</td>
                  <td
                    className={
                      lap.delta !== null
                        ? lap.delta < 0
                          ? "lap-timer__delta--faster"
                          : "lap-timer__delta--slower"
                        : ""
                    }
                  >
                    {lap.delta !== null ? formatDelta(lap.delta) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
