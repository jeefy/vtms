import { useState } from "react";
import type { ScheduleBlock as ScheduleBlockType } from "../../types/event";
import type { Driver, Session } from "../../types/session";

interface ScheduleBlockProps {
  block: ScheduleBlockType;
  eventId: number;
  onUpdate: (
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
  onDelete: (blockId: number) => Promise<{ ok: boolean; error?: string }>;
  drivers: Driver[];
  sessions: Session[];
}

const BLOCK_TYPES = ["practice", "qualifying", "race", "break", "other"] as const;

export function ScheduleBlock({
  block,
  onUpdate,
  onDelete,
  sessions,
}: ScheduleBlockProps) {
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(block.label);
  const [startTime, setStartTime] = useState(block.start_time);
  const [endTime, setEndTime] = useState(block.end_time);
  const [blockType, setBlockType] = useState(block.block_type);
  const [sessionId, setSessionId] = useState<number | null>(block.session_id);
  const [notes, setNotes] = useState(block.notes ?? "");

  const handleSave = async () => {
    await onUpdate(block.id, {
      label,
      startTime,
      endTime,
      blockType,
      sessionId,
      notes: notes || undefined,
    });
    setEditing(false);
  };

  const handleCancel = () => {
    setLabel(block.label);
    setStartTime(block.start_time);
    setEndTime(block.end_time);
    setBlockType(block.block_type);
    setSessionId(block.session_id);
    setNotes(block.notes ?? "");
    setEditing(false);
  };

  return (
    <div className="schedule-block">
      <div className="schedule-block-header">
        <span className="schedule-block-time">
          {block.start_time} - {block.end_time}
        </span>
        <span className={`schedule-block-type schedule-block-type-${block.block_type}`}>
          {block.block_type}
        </span>
        <div className="schedule-block-actions">
          {!editing && (
            <button onClick={() => setEditing(true)} title="Edit">
              Edit
            </button>
          )}
          <button onClick={() => onDelete(block.id)} title="Delete">
            x
          </button>
        </div>
      </div>

      {editing ? (
        <div className="schedule-block-edit">
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Label"
          />
          <div className="schedule-block-edit-row">
            <input
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
            />
            <span>—</span>
            <input
              type="time"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
            />
          </div>
          <select
            value={blockType}
            onChange={(e) =>
              setBlockType(
                e.target.value as (typeof BLOCK_TYPES)[number],
              )
            }
          >
            {BLOCK_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <select
            value={sessionId ?? ""}
            onChange={(e) =>
              setSessionId(
                e.target.value ? parseInt(e.target.value, 10) : null,
              )
            }
          >
            <option value="">No linked session</option>
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label} ({s.session_date})
              </option>
            ))}
          </select>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Notes..."
            rows={2}
          />
          <div className="schedule-block-edit-actions">
            <button onClick={handleSave}>Save</button>
            <button onClick={handleCancel}>Cancel</button>
          </div>
        </div>
      ) : (
        <>
          <div className="schedule-block-label">{block.label}</div>
          {block.notes && (
            <div className="schedule-block-notes">{block.notes}</div>
          )}
        </>
      )}
    </div>
  );
}
