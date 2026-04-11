import { useState, useEffect } from "react";
import type { Session, SessionDetail, SetupEntry } from "../types/session";
import { SetupSheet } from "./SetupSheet";

/** Format milliseconds as M:SS.mmm */
function fmtMs(ms: number | null): string {
  if (ms === null) return "--:--.---";
  const minutes = Math.floor(ms / 60000);
  const seconds = Math.floor((ms % 60000) / 1000);
  const millis = ms % 1000;
  return `${minutes}:${String(seconds).padStart(2, "0")}.${String(millis).padStart(3, "0")}`;
}

interface SessionPanelProps {
  sessions: Session[];
  activeSession: Session | null;
  onNewSession: () => void;
  onEndSession: (id: number) => void;
  onDeleteSession: (id: number) => void;
  onCompare: (idA: number, idB: number) => void;
  onFetchDetail: (id: number) => Promise<{ ok: boolean; detail?: SessionDetail }>;
  onSaveSetup: (
    sessionId: number,
    entries: SetupEntry[],
  ) => Promise<{ ok: boolean; error?: string }>;
  onViewReport?: (id: number) => void;
}

export function SessionPanel({
  sessions,
  activeSession,
  onNewSession,
  onEndSession,
  onDeleteSession,
  onCompare,
  onFetchDetail,
  onSaveSetup,
  onViewReport,
}: SessionPanelProps) {
  const [compareMode, setCompareMode] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [detailSession, setDetailSession] = useState<SessionDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Reset compare selection when mode changes
  useEffect(() => {
    if (!compareMode) setSelected(new Set());
  }, [compareMode]);

  const toggleSelect = (id: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        if (next.size >= 2) return prev; // max 2
        next.add(id);
      }
      return next;
    });
  };

  const handleCompare = () => {
    const ids = [...selected];
    if (ids.length === 2) {
      onCompare(ids[0], ids[1]);
    }
  };

  const handleViewDetail = async (id: number) => {
    if (detailSession?.id === id) {
      setDetailSession(null);
      return;
    }
    setDetailLoading(true);
    const result = await onFetchDetail(id);
    if (result.ok && result.detail) {
      setDetailSession(result.detail);
    }
    setDetailLoading(false);
  };

  return (
    <div className="session-panel">
      <div className="session-panel-header">
        <h3>Sessions</h3>
        <div className="session-panel-actions">
          {activeSession ? (
            <button
              className="session-end-btn"
              onClick={() => onEndSession(activeSession.id)}
            >
              End Session
            </button>
          ) : (
            <button className="session-new-btn" onClick={onNewSession}>
              New Session
            </button>
          )}
          <button
            className={`session-compare-toggle ${compareMode ? "active" : ""}`}
            onClick={() => setCompareMode(!compareMode)}
          >
            Compare
          </button>
        </div>
      </div>

      {activeSession && (
        <div className="session-active-indicator">
          <span className="session-active-dot" />
          <strong>{activeSession.label}</strong>
          {activeSession.driver_name && (
            <span className="session-active-driver">
              {activeSession.driver_name}
            </span>
          )}
        </div>
      )}

      {compareMode && (
        <div className="session-compare-bar">
          <span>Select 2 sessions to compare</span>
          <button onClick={handleCompare} disabled={selected.size !== 2}>
            Compare ({selected.size}/2)
          </button>
        </div>
      )}

      <ul className="session-list">
        {sessions.map((s) => (
          <li
            key={s.id}
            className={`session-item ${
              activeSession?.id === s.id ? "session-item-active" : ""
            } ${selected.has(s.id) ? "session-item-selected" : ""}`}
          >
            {compareMode && (
              <input
                type="checkbox"
                checked={selected.has(s.id)}
                onChange={() => toggleSelect(s.id)}
              />
            )}
            <div
              className="session-item-info"
              onClick={() => handleViewDetail(s.id)}
            >
              <span className="session-item-label">{s.label}</span>
              <span className="session-item-date">{s.session_date}</span>
              {s.driver_name && (
                <span className="session-item-driver">{s.driver_name}</span>
              )}
              <span className="session-item-laps">
                {s.lap_count} laps
                {s.best_ms !== null && ` | Best: ${fmtMs(s.best_ms)}`}
              </span>
            </div>
            {!compareMode && (
              <div className="session-item-actions">
                {s.ended_at && onViewReport && (
                  <button
                    className="session-report-btn"
                    onClick={() => onViewReport(s.id)}
                    title="View Report"
                  >
                    Report
                  </button>
                )}
                <button
                  className="session-delete-btn"
                  onClick={() => onDeleteSession(s.id)}
                  title="Delete session"
                >
                  x
                </button>
              </div>
            )}
          </li>
        ))}
        {sessions.length === 0 && (
          <li className="session-list-empty">No sessions yet</li>
        )}
      </ul>

      {detailLoading && <div className="session-detail-loading">Loading...</div>}

      {detailSession && !detailLoading && (
        <div className="session-detail">
          <div className="session-detail-header">
            <h4>
              {detailSession.label} — {detailSession.session_date}
            </h4>
            <button onClick={() => setDetailSession(null)}>Close</button>
          </div>
          {detailSession.notes && (
            <p className="session-detail-notes">{detailSession.notes}</p>
          )}
          <SetupSheet
            entries={detailSession.setup_entries}
            onSave={(entries) => onSaveSetup(detailSession.id, entries)}
          />
          {detailSession.laps.length > 0 && (
            <div className="session-detail-laps">
              <h4>Laps</h4>
              <table>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Time</th>
                    <th>Delta</th>
                  </tr>
                </thead>
                <tbody>
                  {detailSession.laps.map((lap) => (
                    <tr key={lap.lap_number}>
                      <td>{lap.lap_number}</td>
                      <td>{fmtMs(lap.duration_ms)}</td>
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
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
