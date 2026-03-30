import { useState } from "react";
import { useActiveEvent } from "../contexts/ActiveEventContext";
import { useChecklists } from "../hooks/useChecklists";
import type { Event } from "../types/event";
import type { ChecklistRunDetail, EventChecklistItem } from "../types/event";

interface ChecklistsPanelProps {
  events: Event[];
}

export function ChecklistsPanel({ events }: ChecklistsPanelProps) {
  const { activeEventId } = useActiveEvent();
  const { runs, templates, loading, startRun, toggleItem, signOff, deleteRun, refresh } =
    useChecklists(activeEventId);
  const [signOffName, setSignOffName] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);

  const activeEventName = activeEventId
    ? events.find((e) => e.id === activeEventId)?.name ?? "Unknown Event"
    : null;

  if (!activeEventId) {
    return (
      <div className="checklists-panel">
        <h4>Checklists</h4>
        <div className="checklists-no-event">
          Select an active event in the status bar to use checklists.
        </div>
      </div>
    );
  }

  const inProgress = runs.filter((r) => r.status === "in_progress");
  const completed = runs.filter((r) => r.status === "completed");

  const handleStartRun = async (templateId: number) => {
    if (busy) return;
    setBusy(true);
    await startRun(templateId);
    setBusy(false);
  };

  const handleToggle = async (itemId: number, checked: boolean) => {
    await toggleItem(itemId, checked);
  };

  const handleSignOff = async (runId: number) => {
    const name = signOffName[runId]?.trim();
    if (!name || busy) return;
    setBusy(true);
    await signOff(runId, name);
    setSignOffName((prev) => {
      const next = { ...prev };
      delete next[runId];
      return next;
    });
    setBusy(false);
  };

  const handleDelete = async (runId: number) => {
    if (busy) return;
    setBusy(true);
    await deleteRun(runId);
    setBusy(false);
  };

  return (
    <div className="checklists-panel">
      <div className="checklists-panel-header">
        <h4>Checklists — {activeEventName}</h4>
        <button className="checklists-refresh-btn" onClick={refresh} title="Refresh">
          &#8635;
        </button>
      </div>

      {loading && <div className="checklists-loading">Loading...</div>}

      {/* Template picker */}
      {templates.length > 0 && (
        <div className="checklists-template-section">
          <h5>Start a Checklist</h5>
          <div className="checklists-template-grid">
            {templates.map((t) => (
              <button
                key={t.id}
                className="checklists-template-card"
                onClick={() => handleStartRun(t.id)}
                disabled={busy}
              >
                {t.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {templates.length === 0 && !loading && (
        <div className="checklists-no-templates">
          No checklist templates found. Open an event from Settings &gt; Events,
          then use the Checklist tab &gt; Manage Templates to create them.
        </div>
      )}

      {/* Active runs */}
      {inProgress.length > 0 && (
        <div className="checklists-active-section">
          <h5>In Progress</h5>
          {inProgress.map((run) => (
            <RunCard
              key={run.id}
              run={run}
              onToggle={handleToggle}
              signOffName={signOffName[run.id] ?? ""}
              onSignOffNameChange={(name) =>
                setSignOffName((prev) => ({ ...prev, [run.id]: name }))
              }
              onSignOff={() => handleSignOff(run.id)}
              onDelete={() => handleDelete(run.id)}
              busy={busy}
            />
          ))}
        </div>
      )}

      {/* Completed runs */}
      {completed.length > 0 && (
        <div className="checklists-completed-section">
          <h5>Completed</h5>
          {completed.map((run) => (
            <div key={run.id} className="checklists-completed-run">
              <span className="checklists-completed-name">{run.template_name}</span>
              <span className="checklists-completed-info">
                Signed off by {run.signed_off_by}{" "}
                {run.signed_off_at
                  ? `at ${new Date(run.signed_off_at).toLocaleString()}`
                  : ""}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function RunCard({
  run,
  onToggle,
  signOffName,
  onSignOffNameChange,
  onSignOff,
  onDelete,
  busy,
}: {
  run: ChecklistRunDetail;
  onToggle: (itemId: number, checked: boolean) => void;
  signOffName: string;
  onSignOffNameChange: (name: string) => void;
  onSignOff: () => void;
  onDelete: () => void;
  busy: boolean;
}) {
  const checked = run.items.filter((i) => i.checked).length;
  const total = run.items.length;
  const pct = total > 0 ? Math.round((checked / total) * 100) : 0;

  // Group by category
  const groups = new Map<string, EventChecklistItem[]>();
  for (const item of run.items) {
    const cat = item.category ?? "General";
    const arr = groups.get(cat) ?? [];
    arr.push(item);
    groups.set(cat, arr);
  }

  return (
    <div className="checklists-run">
      <div className="checklists-run-header">
        <span className="checklists-run-name">{run.template_name}</span>
        <button
          className="checklists-run-delete"
          onClick={onDelete}
          disabled={busy}
          title="Delete run"
        >
          &times;
        </button>
      </div>

      <div className="checklists-progress">
        <div className="checklists-progress-bar">
          <div className="checklists-progress-fill" style={{ width: `${pct}%` }} />
        </div>
        <span className="checklists-progress-text">
          {checked}/{total} ({pct}%)
        </span>
      </div>

      {Array.from(groups.entries()).map(([category, items]) => (
        <div key={category} className="checklists-category">
          <h6 className="checklists-category-title">{category}</h6>
          {items.map((item) => (
            <label key={item.id} className="checklists-item">
              <input
                type="checkbox"
                checked={item.checked}
                onChange={(e) => onToggle(item.id, e.target.checked)}
              />
              <span className={item.checked ? "checklists-item-done" : ""}>
                {item.label}
              </span>
            </label>
          ))}
        </div>
      ))}

      <div className="checklists-run-signoff">
        <input
          type="text"
          placeholder="Your name / initials"
          value={signOffName}
          onChange={(e) => onSignOffNameChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") onSignOff();
          }}
        />
        <button
          onClick={onSignOff}
          disabled={busy || !signOffName.trim()}
        >
          Sign Off
        </button>
      </div>
    </div>
  );
}
