import { useState } from "react";
import type { EventDetail } from "../../types/event";
import type { Driver, Session } from "../../types/session";
import { ScheduleBlock } from "./ScheduleBlock";

interface ScheduleBuilderProps {
  event: EventDetail;
  onCreateBlock: (data: {
    dayOffset: number;
    startTime: string;
    endTime: string;
    label: string;
    blockType?: string;
    sessionId?: number;
    notes?: string;
    sortOrder?: number;
  }) => Promise<{ ok: boolean; error?: string }>;
  onUpdateBlock: (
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
  ) => Promise<{ ok: boolean; error?: string }>;
  onDeleteBlock: (blockId: number) => Promise<{ ok: boolean; error?: string }>;
  onAddDriverPlan: (
    blockId: number,
    data: {
      driverId: number;
      stintOrder: number;
      plannedLaps?: number;
      notes?: string;
    },
  ) => Promise<{ ok: boolean; error?: string }>;
  onUpdateDriverPlan: (
    blockId: number,
    planId: number,
    data: Partial<{
      driverId: number;
      stintOrder: number;
      plannedLaps: number | null;
      notes: string;
    }>,
  ) => Promise<{ ok: boolean; error?: string }>;
  onDeleteDriverPlan: (
    blockId: number,
    planId: number,
  ) => Promise<{ ok: boolean; error?: string }>;
  drivers: Driver[];
  sessions: Session[];
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + "T00:00:00");
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function ScheduleBuilder({
  event,
  onCreateBlock,
  onUpdateBlock,
  onDeleteBlock,
  onAddDriverPlan,
  onUpdateDriverPlan,
  onDeleteDriverPlan,
  drivers,
  sessions,
}: ScheduleBuilderProps) {
  // Compute number of days
  const start = new Date(event.start_date + "T00:00:00");
  const end = new Date(event.end_date + "T00:00:00");
  const numDays =
    Math.max(1, Math.round((end.getTime() - start.getTime()) / 86400000) + 1);

  // Group blocks by day_offset
  const blocksByDay = new Map<number, typeof event.schedule>();
  for (const block of event.schedule) {
    const existing = blocksByDay.get(block.day_offset) ?? [];
    existing.push(block);
    blocksByDay.set(block.day_offset, existing);
  }

  // Add-block form state per day
  const [addingDay, setAddingDay] = useState<number | null>(null);
  const [newLabel, setNewLabel] = useState("");
  const [newStart, setNewStart] = useState("09:00");
  const [newEnd, setNewEnd] = useState("10:00");
  const [newType, setNewType] = useState("practice");
  const [busy, setBusy] = useState(false);

  const handleAddBlock = async (dayOffset: number) => {
    if (!newLabel.trim() || busy) return;
    setBusy(true);
    await onCreateBlock({
      dayOffset,
      startTime: newStart,
      endTime: newEnd,
      label: newLabel.trim(),
      blockType: newType,
    });
    setNewLabel("");
    setNewStart("09:00");
    setNewEnd("10:00");
    setNewType("practice");
    setAddingDay(null);
    setBusy(false);
  };

  return (
    <div className="schedule-builder">
      {Array.from({ length: numDays }, (_, i) => {
        const dayDate = addDays(event.start_date, i);
        const blocks = blocksByDay.get(i) ?? [];
        return (
          <div key={i} className="schedule-day">
            <div className="schedule-day-header">
              <h4>
                Day {i + 1} — {dayDate}
              </h4>
              <button onClick={() => setAddingDay(addingDay === i ? null : i)}>
                + Add Block
              </button>
            </div>

            {addingDay === i && (
              <div className="schedule-add-block">
                <input
                  type="text"
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="Block label"
                />
                <div className="schedule-add-block-row">
                  <input
                    type="time"
                    value={newStart}
                    onChange={(e) => setNewStart(e.target.value)}
                  />
                  <span>—</span>
                  <input
                    type="time"
                    value={newEnd}
                    onChange={(e) => setNewEnd(e.target.value)}
                  />
                </div>
                <select
                  value={newType}
                  onChange={(e) => setNewType(e.target.value)}
                >
                  <option value="practice">Practice</option>
                  <option value="qualifying">Qualifying</option>
                  <option value="race">Race</option>
                  <option value="break">Break</option>
                  <option value="other">Other</option>
                </select>
                <div className="schedule-add-block-actions">
                  <button
                    onClick={() => handleAddBlock(i)}
                    disabled={busy || !newLabel.trim()}
                  >
                    {busy ? "Adding..." : "Add"}
                  </button>
                  <button onClick={() => setAddingDay(null)}>Cancel</button>
                </div>
              </div>
            )}

            {blocks.map((block) => (
              <ScheduleBlock
                key={block.id}
                block={block}
                eventId={event.id}
                onUpdate={onUpdateBlock}
                onDelete={onDeleteBlock}
                onAddDriverPlan={onAddDriverPlan}
                onUpdateDriverPlan={onUpdateDriverPlan}
                onDeleteDriverPlan={onDeleteDriverPlan}
                drivers={drivers}
                sessions={sessions}
              />
            ))}

            {blocks.length === 0 && addingDay !== i && (
              <div className="schedule-day-empty">No blocks scheduled</div>
            )}
          </div>
        );
      })}
    </div>
  );
}
