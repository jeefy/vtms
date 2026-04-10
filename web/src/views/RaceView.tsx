import { useEffect, useMemo, useState, type ReactNode } from "react";
import "../styles/race.css";
import { useRoute } from "../contexts/RouterContext";
import type { AlertRule } from "../types/alerts";
import type { EventDetail, ScheduleBlock } from "../types/event";
import type { useEvents } from "../hooks/useEvents";
import { AlertRuleEditor } from "../components/AlertRuleEditor";

interface RaceViewProps {
  strategy?: ReactNode;
  dtc?: ReactNode;
  firmware?: ReactNode;
  alertRules?: AlertRule[];
  onAlertRulesChange?: (rules: AlertRule[]) => void;
  connectionStatus?: string;
  eventsHook: ReturnType<typeof useEvents>;
  activeEventId: number | null;
}

export function RaceView({
  strategy,
  dtc,
  firmware,
  alertRules = [],
  onAlertRulesChange,
  connectionStatus = "unknown",
  eventsHook,
  activeEventId,
}: RaceViewProps) {
  const { navigate } = useRoute();
  const [dtcExpanded, setDtcExpanded] = useState(false);
  const [firmwareExpanded, setFirmwareExpanded] = useState(false);
  const [alertRulesExpanded, setAlertRulesExpanded] = useState(false);
  const [scheduleExpanded, setScheduleExpanded] = useState(true);
  const [activeEventDetail, setActiveEventDetail] = useState<EventDetail | null>(null);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [scheduleError, setScheduleError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    if (activeEventId === null) {
      setActiveEventDetail(null);
      setScheduleLoading(false);
      setScheduleError(null);
      return;
    }

    setScheduleLoading(true);
    eventsHook.fetchEventDetail(activeEventId).then((result) => {
      if (cancelled) return;

      if (result.ok) {
        setActiveEventDetail(result.detail);
        setScheduleError(null);
      } else {
        setActiveEventDetail(null);
        setScheduleError(result.error);
      }

      setScheduleLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [activeEventId, eventsHook.fetchEventDetail]);

  const todaysBlocks = useMemo(() => {
    if (!activeEventDetail) return [] as ScheduleBlock[];

    const eventStart = new Date(`${activeEventDetail.start_date}T00:00:00`);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const dayOffset = Math.floor((today.getTime() - eventStart.getTime()) / 86400000);

    return activeEventDetail.schedule
      .filter((block) => block.day_offset === dayOffset)
      .sort((a, b) => {
        if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
        return a.start_time.localeCompare(b.start_time);
      });
  }, [activeEventDetail]);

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
      </div>

      <div className="race-view__section">
        <button
          className="race-view__section-header"
          onClick={() => setScheduleExpanded((v) => !v)}
          aria-expanded={scheduleExpanded}
        >
          <span className={`race-view__arrow ${scheduleExpanded ? "race-view__arrow--open" : ""}`}>&#9654;</span>
          Race Schedule
        </button>
        {scheduleExpanded && (
          <div className="race-view__section-body">
            <div className="race-view__schedule-row">
              <span className="race-view__schedule-title">
                {activeEventDetail ? activeEventDetail.name : "No active event"}
              </span>
              <button
                className="race-view__schedule-btn"
                onClick={() => {
                  if (activeEventId === null) return;
                  navigate({ view: "events", eventId: activeEventId, tab: "schedule" });
                }}
                disabled={activeEventId === null}
              >
                Edit Schedule
              </button>
            </div>

            {scheduleLoading && <p className="race-view__schedule-empty">Loading schedule...</p>}
            {!scheduleLoading && scheduleError && (
              <p className="race-view__schedule-empty">Unable to load schedule: {scheduleError}</p>
            )}
            {!scheduleLoading && !scheduleError && activeEventId === null && (
              <p className="race-view__schedule-empty">Set an active event to view today&apos;s schedule.</p>
            )}
            {!scheduleLoading && !scheduleError && activeEventId !== null && todaysBlocks.length === 0 && (
              <p className="race-view__schedule-empty">No schedule blocks for today.</p>
            )}
            {!scheduleLoading && !scheduleError && todaysBlocks.length > 0 && (
              <div className="race-view__schedule-list">
                {todaysBlocks.map((block) => (
                  <div key={block.id} className="race-view__schedule-item">
                    <div className="race-view__schedule-item-row">
                      <span className="race-view__schedule-time">{block.start_time} - {block.end_time}</span>
                      <span className={`race-view__schedule-type race-view__schedule-type-${block.block_type}`}>
                        {block.block_type}
                      </span>
                    </div>
                    <div className="race-view__schedule-label">{block.label}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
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
