import { useState, type FormEvent } from "react";
import type { Event } from "../../types/event";

interface EventModalProps {
  event?: Event;
  onSave: (data: {
    name: string;
    track?: string;
    startDate: string;
    endDate: string;
    notes?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}

export function EventModal({ event, onSave, onClose }: EventModalProps) {
  const [name, setName] = useState(event?.name ?? "");
  const [track, setTrack] = useState(event?.track ?? "");
  const [startDate, setStartDate] = useState(event?.start_date ?? "");
  const [endDate, setEndDate] = useState(event?.end_date ?? "");
  const [notes, setNotes] = useState(event?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !startDate || !endDate) return;
    setBusy(true);
    setError(null);
    const result = await onSave({
      name: name.trim(),
      track: track.trim() || undefined,
      startDate,
      endDate,
      notes: notes.trim() || undefined,
    });
    if (!result.ok) {
      setError(result.error ?? "Failed to save event");
      setBusy(false);
    } else {
      onClose();
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="event-modal" onClick={(e) => e.stopPropagation()}>
        <h2>{event ? "Edit Event" : "New Event"}</h2>
        {error && <div className="event-modal-error">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="event-modal-field">
            <label>Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Event name"
              required
            />
          </div>

          <div className="event-modal-field">
            <label>Track</label>
            <input
              type="text"
              value={track}
              onChange={(e) => setTrack(e.target.value)}
              placeholder="Track / venue"
            />
          </div>

          <div className="event-modal-field">
            <label>Start Date</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              required
            />
          </div>

          <div className="event-modal-field">
            <label>End Date</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              required
            />
          </div>

          <div className="event-modal-field">
            <label>Notes</label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional notes..."
              rows={3}
            />
          </div>

          <div className="event-modal-actions">
            <button
              type="submit"
              disabled={busy || !name.trim() || !startDate || !endDate}
            >
              {busy ? "Saving..." : event ? "Save Changes" : "Create Event"}
            </button>
            <button type="button" onClick={onClose} disabled={busy}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
