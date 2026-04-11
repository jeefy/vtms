import type { ScanResultItem } from "../types/sdr";

interface ScanResultsProps {
  results: ScanResultItem[];
  onTune: (freq_hz: number) => void;
}

export function ScanResults({ results, onTune }: ScanResultsProps) {
  if (results.length === 0) {
    return <div className="scan-results__empty">No results found.</div>;
  }

  // Auto-detect mode based on the presence of fields
  const isRecommend = results.some((r) => r.score !== undefined);

  const sortedResults = [...results].sort((a, b) => {
    if (isRecommend && a.score !== undefined && b.score !== undefined) {
      return b.score - a.score;
    }
    // Handle cases where power_db is undefined
    const aPower = a.power_db ?? -Infinity;
    const bPower = b.power_db ?? -Infinity;
    return bPower - aPower;
  });

  return (
    <div className="scan-results">
      <div className="scan-results__header">
        Scan Results ({results.length}) {isRecommend ? "- RECOMMEND" : ""}
      </div>
      <div className="scan-results__table-container">
        <table className="scan-results__table">
          <thead>
            <tr>
              {isRecommend && <th>Rank</th>}
              <th>Frequency</th>
              {isRecommend && <th>Score</th>}
              <th>Power (dB)</th>
              {isRecommend && <th>Active Passes</th>}
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {sortedResults.map((res, i) => (
              <tr key={res.frequency_hz} className={res.active ? "scan-results__row--active" : ""}>
                {isRecommend && <td>#{i + 1}</td>}
                <td 
                  className="scan-results__freq" 
                  onClick={() => onTune(res.frequency_hz)}
                  title="Click to tune SDR"
                >
                  {res.frequency_str}
                </td>
                {isRecommend && <td>{res.score?.toFixed(1) || "-"}</td>}
                <td>{res.power_db?.toFixed(1) ?? "-"}</td>
                {isRecommend && <td>{res.active_count || 0}/{res.total_passes || 0}</td>}
                <td className={`scan-results__status scan-results__status--${res.active ? "active" : "clear"}`}>
                  {res.status || (res.active ? "Active" : "Clear")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
