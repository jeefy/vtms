import type { PersistedLap } from "../../types/session";
import type { SectorTime } from "../../types/analysis";

/** Format milliseconds as M:SS.mmm */
function fmtMs(ms: number | null): string {
  if (ms === null) return "--:--.---";
  const minutes = Math.floor(ms / 60000);
  const seconds = Math.floor((ms % 60000) / 1000);
  const millis = ms % 1000;
  return `${minutes}:${String(seconds).padStart(2, "0")}.${String(millis).padStart(3, "0")}`;
}

interface LapSummaryTabProps {
  laps: PersistedLap[];
  stats: {
    lapCount: number;
    bestMs: number | null;
    avgMs: number | null;
    medianMs: number | null;
    stddevMs: number | null;
  };
  sectors: Record<number, SectorTime[]>;
}

export function LapSummaryTab({ laps, stats, sectors }: LapSummaryTabProps) {
  const bestMs = laps.length > 0
    ? Math.min(...laps.map((l) => l.duration_ms))
    : null;

  // Determine sector columns from first lap's sectors
  const sectorNums = laps.length > 0 && sectors[laps[0].id]
    ? sectors[laps[0].id].map((s) => s.sector_num)
    : [];

  return (
    <div className="lap-summary-tab">
      <div className="summary-stats">
        <div className="stat-card">
          <span className="stat-label">Laps</span>
          <span className="stat-value">{stats.lapCount}</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Best</span>
          <span className="stat-value">{fmtMs(stats.bestMs)}</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Average</span>
          <span className="stat-value">{fmtMs(stats.avgMs)}</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Median</span>
          <span className="stat-value">{fmtMs(stats.medianMs)}</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Std Dev</span>
          <span className="stat-value">
            {stats.stddevMs !== null ? `${(stats.stddevMs / 1000).toFixed(2)}s` : "—"}
          </span>
        </div>
      </div>

      <table className="lap-table">
        <thead>
          <tr>
            <th>Lap</th>
            <th>Time</th>
            <th>Delta</th>
            {sectorNums.map((n) => (
              <th key={n}>S{n}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {laps.map((lap) => {
            const isBest = lap.duration_ms === bestMs;
            const lapSectors = sectors[lap.id] ?? [];

            return (
              <tr key={lap.id} className={isBest ? "lap-row-best" : ""}>
                <td>{lap.lap_number}</td>
                <td className="lap-time">{fmtMs(lap.duration_ms)}</td>
                <td
                  className={
                    lap.delta_ms === null
                      ? ""
                      : lap.delta_ms <= 0
                        ? "lap-delta-fast"
                        : "lap-delta-slow"
                  }
                >
                  {lap.delta_ms !== null
                    ? `${lap.delta_ms > 0 ? "+" : ""}${(lap.delta_ms / 1000).toFixed(3)}s`
                    : ""}
                </td>
                {sectorNums.map((n) => {
                  const sector = lapSectors.find((s) => s.sector_num === n);
                  return (
                    <td key={n} className="sector-time">
                      {sector ? fmtMs(sector.duration_ms) : "—"}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
