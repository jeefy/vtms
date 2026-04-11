import type { SessionComparison } from "../types/session";

/** Format milliseconds as M:SS.mmm */
function fmtMs(ms: number | null): string {
  if (ms === null) return "--:--.---";
  const minutes = Math.floor(ms / 60000);
  const seconds = Math.floor((ms % 60000) / 1000);
  const millis = ms % 1000;
  return `${minutes}:${String(seconds).padStart(2, "0")}.${String(millis).padStart(3, "0")}`;
}

interface SessionCompareProps {
  comparison: SessionComparison;
  onClose: () => void;
}

export function SessionCompare({ comparison, onClose }: SessionCompareProps) {
  const { setupDiff, statsA, statsB, driverMismatch } = comparison;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="session-compare" onClick={(e) => e.stopPropagation()}>
        <div className="session-compare-header">
          <h2>Session Comparison</h2>
          <button onClick={onClose}>Close</button>
        </div>

        {driverMismatch && (
          <div className="session-compare-warning">
            Different drivers — comparison may not be meaningful
          </div>
        )}

        <div className="session-compare-section">
          <h3>Lap Statistics</h3>
          <table className="session-compare-stats">
            <thead>
              <tr>
                <th>Metric</th>
                <th>{statsA.sessionLabel}{statsA.driverName ? ` (${statsA.driverName})` : ""}</th>
                <th>{statsB.sessionLabel}{statsB.driverName ? ` (${statsB.driverName})` : ""}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Laps (filtered)</td>
                <td>{statsA.lapCount}</td>
                <td>{statsB.lapCount}</td>
              </tr>
              <tr>
                <td>Best</td>
                <td>{fmtMs(statsA.bestMs)}</td>
                <td>{fmtMs(statsB.bestMs)}</td>
              </tr>
              <tr>
                <td>Average</td>
                <td>{fmtMs(statsA.avgMs)}</td>
                <td>{fmtMs(statsB.avgMs)}</td>
              </tr>
              <tr>
                <td>Median</td>
                <td>{fmtMs(statsA.medianMs)}</td>
                <td>{fmtMs(statsB.medianMs)}</td>
              </tr>
              <tr>
                <td>Std Dev</td>
                <td>{statsA.stddevMs !== null ? `${(statsA.stddevMs / 1000).toFixed(3)}s` : "--"}</td>
                <td>{statsB.stddevMs !== null ? `${(statsB.stddevMs / 1000).toFixed(3)}s` : "--"}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {setupDiff.length > 0 && (
          <div className="session-compare-section">
            <h3>Setup Differences</h3>
            <table className="session-compare-diff">
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Parameter</th>
                  <th>{statsA.sessionLabel}</th>
                  <th>{statsB.sessionLabel}</th>
                </tr>
              </thead>
              <tbody>
                {setupDiff.map((d) => (
                  <tr key={`${d.category}-${d.parameter}`}>
                    <td>{d.category}</td>
                    <td>{d.parameter}</td>
                    <td className={d.valueA === null ? "setup-diff-missing" : ""}>
                      {d.valueA ?? "(none)"}
                      {d.unitA ? ` ${d.unitA}` : ""}
                    </td>
                    <td className={d.valueB === null ? "setup-diff-missing" : ""}>
                      {d.valueB ?? "(none)"}
                      {d.unitB ? ` ${d.unitB}` : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {setupDiff.length === 0 && (
          <div className="session-compare-section">
            <h3>Setup Differences</h3>
            <p>No setup differences found.</p>
          </div>
        )}
      </div>
    </div>
  );
}
