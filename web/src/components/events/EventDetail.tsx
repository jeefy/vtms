import { useState, useEffect, useCallback } from "react";
import type { EventDetail as EventDetailType, ChecklistRun, ChecklistTemplate } from "../../types/event";
import { useEvents } from "../../hooks/useEvents";
import { useDrivers } from "../../hooks/useDrivers";
import { useSession } from "../../hooks/useSession";
import { ScheduleBuilder } from "./ScheduleBuilder";
import { EventModal } from "./EventModal";
import { ChecklistTemplateManager } from "./ChecklistTemplateManager";

type TabId = "schedule" | "checklist" | "sessions";

const TABS: Array<{ id: TabId; label: string }> = [
  { id: "schedule", label: "Schedule" },
  { id: "checklist", label: "Checklist" },
  { id: "sessions", label: "Sessions" },
];

interface EventDetailProps {
  eventId: number;
  onClose: () => void;
}

export function EventDetail({ eventId, onClose }: EventDetailProps) {
  const [activeTab, setActiveTab] = useState<TabId>("schedule");
  const [detail, setDetail] = useState<EventDetailType | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [checklistRuns, setChecklistRuns] = useState<ChecklistRun[]>([]);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [templateManagerOpen, setTemplateManagerOpen] = useState(false);
  const [templates, setTemplates] = useState<ChecklistTemplate[]>([]);
  const [linkSessionId, setLinkSessionId] = useState<number | "">(""); 

  const events = useEvents();
  const drivers = useDrivers();
  const session = useSession();

  const loadDetail = useCallback(async () => {
    setLoading(true);
    const result = await events.fetchEventDetail(eventId);
    if (result.ok) {
      setDetail(result.detail);
      setError(null);
    } else {
      setError(result.error);
    }
    setLoading(false);
  }, [eventId, events.fetchEventDetail]);

  const API = import.meta.env.VITE_GOPRO_API_URL ?? "";

  const loadChecklistRuns = useCallback(async () => {
    try {
      const res = await fetch(`${API}/api/events/${eventId}/checklist-runs`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setChecklistRuns(data.runs ?? []);
    } catch {
      setChecklistRuns([]);
    }
  }, [eventId, API]);

  const loadTemplates = useCallback(async () => {
    const result = await events.fetchTemplates();
    if (result.ok) setTemplates(result.templates);
  }, [events.fetchTemplates]);

  useEffect(() => {
    loadDetail();
    loadChecklistRuns();
    loadTemplates();
  }, [loadDetail, loadChecklistRuns, loadTemplates]);

  // ── Schedule handlers ─────────────────────────────────

  const handleCreateBlock = useCallback(
    async (data: {
      dayOffset: number;
      startTime: string;
      endTime: string;
      label: string;
      blockType?: string;
      sessionId?: number;
      notes?: string;
      sortOrder?: number;
    }) => {
      const result = await events.createScheduleBlock(eventId, data);
      if (result.ok) await loadDetail();
      return result;
    },
    [eventId, events.createScheduleBlock, loadDetail],
  );

  const handleUpdateBlock = useCallback(
    async (
      blockId: number,
      data: Partial<{
        dayOffset: number;
        startTime: string;
        endTime: string;
        label: string;
        blockType: string;
        sessionId: number | null;
        notes: string;
        sortOrder: number;
      }>,
    ) => {
      const result = await events.updateScheduleBlock(eventId, blockId, data);
      if (result.ok) await loadDetail();
      return result;
    },
    [eventId, events.updateScheduleBlock, loadDetail],
  );

  const handleDeleteBlock = useCallback(
    async (blockId: number) => {
      const result = await events.deleteScheduleBlock(eventId, blockId);
      if (result.ok) await loadDetail();
      return result;
    },
    [eventId, events.deleteScheduleBlock, loadDetail],
  );

  const handleAddDriverPlan = useCallback(
    async (
      blockId: number,
      data: {
        driverId: number;
        stintOrder: number;
        plannedLaps?: number;
        notes?: string;
      },
    ) => {
      const result = await events.addDriverPlan(eventId, blockId, data);
      if (result.ok) await loadDetail();
      return result;
    },
    [eventId, events.addDriverPlan, loadDetail],
  );

  const handleUpdateDriverPlan = useCallback(
    async (
      blockId: number,
      planId: number,
      data: Partial<{
        driverId: number;
        stintOrder: number;
        plannedLaps: number | null;
        notes: string;
      }>,
    ) => {
      const result = await events.updateDriverPlan(
        eventId,
        blockId,
        planId,
        data,
      );
      if (result.ok) await loadDetail();
      return result;
    },
    [eventId, events.updateDriverPlan, loadDetail],
  );

  const handleDeleteDriverPlan = useCallback(
    async (blockId: number, planId: number) => {
      const result = await events.deleteDriverPlan(eventId, blockId, planId);
      if (result.ok) await loadDetail();
      return result;
    },
    [eventId, events.deleteDriverPlan, loadDetail],
  );

  // ── Session linking handlers ──────────────────────────

  const handleLinkSession = useCallback(async () => {
    if (linkSessionId === "") return;
    const result = await events.linkSession(eventId, linkSessionId);
    if (result.ok) {
      await loadDetail();
      setLinkSessionId("");
    }
  }, [eventId, linkSessionId, events.linkSession, loadDetail]);

  const handleUnlinkSession = useCallback(
    async (sessionId: number) => {
      const result = await events.unlinkSession(eventId, sessionId);
      if (result.ok) await loadDetail();
    },
    [eventId, events.unlinkSession, loadDetail],
  );

  // ── Event edit/delete ─────────────────────────────────

  const handleEditEvent = useCallback(
    async (data: {
      name: string;
      track?: string;
      startDate: string;
      endDate: string;
      notes?: string;
    }) => {
      const result = await events.updateEvent(eventId, data);
      if (result.ok) await loadDetail();
      return result;
    },
    [eventId, events.updateEvent, loadDetail],
  );

  const handleDeleteEvent = useCallback(async () => {
    const result = await events.deleteEvent(eventId);
    if (result.ok) onClose();
  }, [eventId, events.deleteEvent, onClose]);

  // ── Template management callbacks ─────────────────────

  const handleCreateTemplate = useCallback(
    async (name: string) => {
      const result = await events.createTemplate(name);
      if (result.ok) await loadTemplates();
      return result;
    },
    [events.createTemplate, loadTemplates],
  );

  const handleDeleteTemplate = useCallback(
    async (id: number) => {
      const result = await events.deleteTemplate(id);
      if (result.ok) await loadTemplates();
      return result;
    },
    [events.deleteTemplate, loadTemplates],
  );

  // ── Render ────────────────────────────────────────────

  if (loading) {
    return (
      <div className="event-detail">
        <div className="event-detail-loading">Loading event...</div>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="event-detail">
        <div className="event-detail-error">
          <p>Failed to load event: {error ?? "No data"}</p>
          <button onClick={loadDetail}>Retry</button>
          <button onClick={onClose}>Close</button>
        </div>
      </div>
    );
  }

  // Sessions available for linking (not already linked)
  const linkedIds = new Set(detail.sessions.map((s) => s.session_id));
  const availableSessions = session.sessions.filter(
    (s) => !linkedIds.has(s.id),
  );

  return (
    <div className="event-detail">
      <div className="event-detail-header">
        <div className="event-detail-title">
          <h2>
            {detail.name}
            {detail.track && (
              <span className="event-detail-track"> — {detail.track}</span>
            )}
          </h2>
          <span className="event-detail-dates">
            {detail.start_date} — {detail.end_date}
          </span>
        </div>
        <div className="event-detail-actions">
          <button onClick={() => setEditModalOpen(true)}>Edit</button>
          <button onClick={handleDeleteEvent}>Delete</button>
          <button className="event-detail-close-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>

      {detail.notes && (
        <p className="event-detail-notes">{detail.notes}</p>
      )}

      <nav className="event-detail-tabs">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            className={`event-detail-tab ${activeTab === tab.id ? "event-detail-tab-active" : ""}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      <div className="event-detail-content">
        {activeTab === "schedule" && (
          <ScheduleBuilder
            event={detail}
            onCreateBlock={handleCreateBlock}
            onUpdateBlock={handleUpdateBlock}
            onDeleteBlock={handleDeleteBlock}
            onAddDriverPlan={handleAddDriverPlan}
            onUpdateDriverPlan={handleUpdateDriverPlan}
            onDeleteDriverPlan={handleDeleteDriverPlan}
            drivers={drivers.drivers}
            sessions={session.sessions}
          />
        )}

        {activeTab === "checklist" && (
          <div className="event-checklist-summary">
            <div className="event-checklist-actions">
              <button onClick={() => setTemplateManagerOpen(true)}>
                Manage Templates
              </button>
            </div>
            <p className="event-checklist-hint">
              Create checklist templates above, then set this event as your
              active event in the status bar to start runs from the
              dashboard <strong>Checklists</strong> panel.
            </p>
            {checklistRuns.length === 0 ? (
              <p className="event-checklist-empty">No checklist runs for this event yet.</p>
            ) : (
              <ul className="event-checklist-runs">
                {checklistRuns.map((run) => (
                  <li key={run.id} className="event-checklist-run-item">
                    <span className="event-checklist-run-name">{run.template_name}</span>
                    <span className={`event-checklist-run-status event-checklist-run-status--${run.status}`}>
                      {run.status === "completed" ? "Signed off" : "In progress"}
                    </span>
                    <span className="event-checklist-run-date">
                      {new Date(run.started_at).toLocaleDateString()}
                    </span>
                    {run.signed_off_by && (
                      <span className="event-checklist-run-signer">
                        by {run.signed_off_by}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {activeTab === "sessions" && (
          <div className="event-sessions-tab">
            <h4>Linked Sessions</h4>
            <ul className="event-sessions-list">
              {detail.sessions.map((es) => (
                <li key={es.session_id} className="event-session-item">
                  <span className="event-session-label">{es.label}</span>
                  <span className="event-session-date">
                    {es.session_date}
                  </span>
                  {es.driver_name && (
                    <span className="event-session-driver">
                      {es.driver_name}
                    </span>
                  )}
                  <button
                    className="event-session-unlink"
                    onClick={() => handleUnlinkSession(es.session_id)}
                    title="Unlink"
                  >
                    x
                  </button>
                </li>
              ))}
              {detail.sessions.length === 0 && (
                <li className="event-sessions-empty">
                  No sessions linked
                </li>
              )}
            </ul>

            {availableSessions.length > 0 && (
              <div className="event-session-link">
                <select
                  value={linkSessionId}
                  onChange={(e) =>
                    setLinkSessionId(
                      e.target.value
                        ? parseInt(e.target.value, 10)
                        : "",
                    )
                  }
                >
                  <option value="">Select session to link</option>
                  {availableSessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label} ({s.session_date})
                      {s.driver_name ? ` - ${s.driver_name}` : ""}
                    </option>
                  ))}
                </select>
                <button
                  onClick={handleLinkSession}
                  disabled={linkSessionId === ""}
                >
                  Link Session
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {editModalOpen && (
        <EventModal
          event={detail}
          onSave={handleEditEvent}
          onClose={() => setEditModalOpen(false)}
        />
      )}

      {templateManagerOpen && (
        <ChecklistTemplateManager
          templates={templates}
          onClose={() => setTemplateManagerOpen(false)}
          onCreateTemplate={handleCreateTemplate}
          onDeleteTemplate={handleDeleteTemplate}
          onFetchDetail={events.fetchTemplateDetail}
          onAddItem={events.addTemplateItem}
          onUpdateItem={events.updateTemplateItem}
          onDeleteItem={events.deleteTemplateItem}
        />
      )}
    </div>
  );
}
