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

const SECTOR_COLORS = [
  "#2196F3", "#FF9800", "#4CAF50", "#E91E63", "#9C27B0", "#00BCD4",
];

interface SectorTabProps {
  laps: PersistedLap[];
  sectors: Record<number, SectorTime[]>;
  loading: boolean;
  error: string | null;
  onCompute: () => void;
}

export function SectorTab({ laps, sectors, loading, error, onCompute }: SectorTabProps) {
  const hasSectors = Object.keys(sectors).length > 0;

  if (!hasSectors) {
    return (
      <div className="sector-tab">
        <div className="sector-empty">
          <p>No sector data available.</p>
          <button onClick={onCompute} disabled={loading}>
            {loading ? "Computing..." : "Compute Sectors from GPS"}
          </button>
          {error && <p className="sector-error">{error}</p>}
        </div>
      </div>
    );
  }

  // Determine sector numbers from first available lap
  const firstLapSectors = Object.values(sectors)[0] ?? [];
  const sectorNums = firstLapSectors.map((s) => s.sector_num);

  // Find best sector time per sector number across all laps
  const bestPerSector: Record<number, number> = {};
  for (const sectorNum of sectorNums) {
    let best = Infinity;
    for (const lapSectors of Object.values(sectors)) {
      const s = lapSectors.find((sec) => sec.sector_num === sectorNum);
      if (s && s.duration_ms < best) best = s.duration_ms;
    }
    bestPerSector[sectorNum] = best;
  }

  // Find the max total lap duration for bar scaling
  const maxDuration = Math.max(
    ...laps.map((l) => l.duration_ms),
    1, // prevent zero
  );

  return (
    <div className="sector-tab">
      <div className="sector-legend">
        {sectorNums.map((n, i) => (
          <span key={n} className="sector-legend-item">
            <span
              className="sector-color-swatch"
              style={{ backgroundColor: SECTOR_COLORS[i % SECTOR_COLORS.length] }}
            />
            Sector {n}
          </span>
        ))}
      </div>

      <div className="sector-bars">
        {laps.map((lap) => {
          const lapSectors = sectors[lap.id] ?? [];
          return (
            <div key={lap.id} className="sector-bar-row">
              <span className="sector-bar-label">L{lap.lap_number}</span>
              <div className="sector-bar-track">
                {lapSectors.map((s, i) => {
                  const widthPct = (s.duration_ms / maxDuration) * 100;
                  return (
                    <div
                      key={s.sector_num}
                      className="sector-bar-segment"
                      style={{
                        width: `${widthPct}%`,
                        backgroundColor: SECTOR_COLORS[i % SECTOR_COLORS.length],
                        opacity: s.duration_ms === bestPerSector[s.sector_num] ? 1 : 0.7,
                      }}
                      title={`S${s.sector_num}: ${fmtMs(s.duration_ms)}`}
                    />
                  );
                })}
              </div>
              <span className="sector-bar-total">{fmtMs(lap.duration_ms)}</span>
            </div>
          );
        })}
      </div>

      <table className="sector-table">
        <thead>
          <tr>
            <th>Lap</th>
            {sectorNums.map((n) => (
              <th key={n}>S{n}</th>
            ))}
            <th>Total</th>
          </tr>
        </thead>
        <tbody>
          {laps.map((lap) => {
            const lapSectors = sectors[lap.id] ?? [];
            return (
              <tr key={lap.id}>
                <td>{lap.lap_number}</td>
                {sectorNums.map((n) => {
                  const s = lapSectors.find((sec) => sec.sector_num === n);
                  const isBest = s && s.duration_ms === bestPerSector[n];
                  return (
                    <td key={n} className={isBest ? "sector-best" : ""}>
                      {s ? fmtMs(s.duration_ms) : "—"}
                    </td>
                  );
                })}
                <td>{fmtMs(lap.duration_ms)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <button className="sector-recompute" onClick={onCompute} disabled={loading}>
        {loading ? "Recomputing..." : "Recompute Sectors"}
      </button>
    </div>
  );
}
