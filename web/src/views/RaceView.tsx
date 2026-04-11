import { useState, type ReactNode } from "react";
import "../styles/race.css";
import { useRoute } from "../contexts/RouterContext";
import { useActiveEvent } from "../contexts/ActiveEventContext";
import type { AlertRule } from "../types/alerts";
import { AlertRuleEditor } from "../components/AlertRuleEditor";

interface RaceViewProps {
  strategy?: ReactNode;
  dtc?: ReactNode;
  firmware?: ReactNode;
  alertRules?: AlertRule[];
  onAlertRulesChange?: (rules: AlertRule[]) => void;
  connectionStatus?: string;
}

export function RaceView({
  strategy,
  dtc,
  firmware,
  alertRules = [],
  onAlertRulesChange,
  connectionStatus = "unknown",
}: RaceViewProps) {
  const { navigate } = useRoute();
  const { activeEventId } = useActiveEvent();
  const [dtcExpanded, setDtcExpanded] = useState(false);
  const [firmwareExpanded, setFirmwareExpanded] = useState(false);
  const [alertRulesExpanded, setAlertRulesExpanded] = useState(false);

  return (
    <div className="race-view">
      <div className="race-view__header">
        <h2>Race</h2>
        <button
          className="race-view__pitboard-btn"
          onClick={() => navigate({ view: "pitboard" })}
        >
          Open Pit Board
        </button>
      </div>

      <div className="race-view__main">
        <div className="race-view__strategy">
          {strategy}
        </div>

        <section className="race-view__schedule-access" aria-label="Schedule management">
          <h3 className="race-view__schedule-title">Race Schedule</h3>
          {activeEventId !== null ? (
            <>
              <p className="race-view__schedule-copy">
                Update run order, session blocks, and timing for the active event.
              </p>
              <div className="race-view__schedule-actions">
                <button
                  className="race-view__schedule-btn"
                  onClick={() =>
                    navigate({ view: "events", eventId: activeEventId, tab: "schedule", action: "new" })
                  }
                >
                  Create Schedule Block
                </button>
                <button
                  className="race-view__schedule-btn race-view__schedule-btn--secondary"
                  onClick={() => navigate({ view: "events", eventId: activeEventId, tab: "schedule" })}
                >
                  Edit Race Schedule
                </button>
              </div>
            </>
          ) : (
            <p className="race-view__schedule-empty">
              Select an event to manage the race schedule
            </p>
          )}
        </section>
      </div>

      {/* DTC — collapsible */}
      <div className="race-view__section">
        <button
          className="race-view__section-header"
          onClick={() => setDtcExpanded((v) => !v)}
          aria-expanded={dtcExpanded}
        >
          <span className={`race-view__arrow ${dtcExpanded ? "race-view__arrow--open" : ""}`}>&#9654;</span>
          Diagnostic Trouble Codes
          {connectionStatus !== "connected" && (
            <span className="race-view__status-badge">{connectionStatus}</span>
          )}
        </button>
        {dtcExpanded && <div className="race-view__section-body">{dtc}</div>}
      </div>

      {/* Firmware — collapsible */}
      <div className="race-view__section">
        <button
          className="race-view__section-header"
          onClick={() => setFirmwareExpanded((v) => !v)}
          aria-expanded={firmwareExpanded}
        >
          <span className={`race-view__arrow ${firmwareExpanded ? "race-view__arrow--open" : ""}`}>&#9654;</span>
          Firmware Status
        </button>
        {firmwareExpanded && <div className="race-view__section-body">{firmware}</div>}
      </div>

      {/* Alert Rules — collapsible editor */}
      <div className="race-view__section">
        <button
          className="race-view__section-header"
          onClick={() => setAlertRulesExpanded((v) => !v)}
          aria-expanded={alertRulesExpanded}
        >
          <span className={`race-view__arrow ${alertRulesExpanded ? "race-view__arrow--open" : ""}`}>&#9654;</span>
          Alert Rules
        </button>
        {alertRulesExpanded && (
          <div className="race-view__section-body">
            <AlertRuleEditor rules={alertRules} onChange={onAlertRulesChange ?? (() => {})} />
          </div>
        )}
      </div>
    </div>
  );
}
