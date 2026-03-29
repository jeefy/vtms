import { useState } from "react";
import { useReport, useSectors } from "../../hooks/useReport";
import { LapSummaryTab } from "./LapSummaryTab";
import { TelemetryTab } from "./TelemetryTab";
import { TrackMapTab } from "./TrackMapTab";
import { SectorTab } from "./SectorTab";
import { TrendTab } from "./TrendTab";

type TabId = "summary" | "telemetry" | "track" | "sectors" | "trends";

const TABS: Array<{ id: TabId; label: string }> = [
  { id: "summary", label: "Summary" },
  { id: "telemetry", label: "Telemetry" },
  { id: "track", label: "Track" },
  { id: "sectors", label: "Sectors" },
  { id: "trends", label: "Trends" },
];

interface AnalysisViewProps {
  sessionId: number;
  onClose: () => void;
}

export function AnalysisView({ sessionId, onClose }: AnalysisViewProps) {
  const [activeTab, setActiveTab] = useState<TabId>("summary");
  const { report, loading, error, refresh } = useReport(sessionId);
  const sectorState = useSectors(sessionId);

  if (loading) {
    return (
      <div className="analysis-view">
        <div className="analysis-loading">Loading report...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="analysis-view">
        <div className="analysis-error">
          <p>Failed to load report: {error}</p>
          <button onClick={refresh}>Retry</button>
          <button onClick={onClose}>Close</button>
        </div>
      </div>
    );
  }

  if (!report) {
    return (
      <div className="analysis-view">
        <div className="analysis-empty">No report data available.</div>
        <button onClick={onClose}>Close</button>
      </div>
    );
  }

  return (
    <div className="analysis-view">
      <div className="analysis-header">
        <h2>
          {report.session.label} — {report.session.session_date}
          {report.session.driver_name && (
            <span className="analysis-driver"> ({report.session.driver_name})</span>
          )}
        </h2>
        <button className="analysis-close-btn" onClick={onClose}>
          Close
        </button>
      </div>

      <nav className="analysis-tabs">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            className={`analysis-tab ${activeTab === tab.id ? "analysis-tab-active" : ""}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      <div className="analysis-content">
        {activeTab === "summary" && (
          <LapSummaryTab
            laps={report.laps}
            stats={report.stats}
            sectors={report.sectors}
          />
        )}
        {activeTab === "telemetry" && (
          <TelemetryTab
            channels={report.channels}
            samples={report.samples}
            laps={report.laps}
          />
        )}
        {activeTab === "track" && (
          <TrackMapTab
            laps={report.laps}
            sectors={sectorState.sectors}
          />
        )}
        {activeTab === "sectors" && (
          <SectorTab
            laps={report.laps}
            sectors={sectorState.sectors}
            loading={sectorState.loading}
            error={sectorState.error}
            onCompute={() => sectorState.computeSectors()}
          />
        )}
        {activeTab === "trends" && (
          <TrendTab driverId={null} />
        )}
      </div>
    </div>
  );
}
