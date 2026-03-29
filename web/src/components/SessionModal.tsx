import { useState, type FormEvent } from "react";
import type { Driver, Session } from "../types/session";

interface SessionModalProps {
  drivers: Driver[];
  sessions: Session[];
  onSave: (
    label: string,
    driverId?: number,
    copySetupFrom?: number,
    notes?: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}

const PRESET_LABELS = ["Practice", "Qualifying", "Race", "Warmup"] as const;

export function SessionModal({
  drivers,
  sessions,
  onSave,
  onClose,
}: SessionModalProps) {
  const [label, setLabel] = useState("");
  const [driverId, setDriverId] = useState<number | undefined>(undefined);
  const [copySetupFrom, setCopySetupFrom] = useState<number | undefined>(
    undefined,
  );
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return;
    setBusy(true);
    setError(null);
    const result = await onSave(label.trim(), driverId, copySetupFrom, notes || undefined);
    if (!result.ok) {
      setError(result.error ?? "Failed to create session");
      setBusy(false);
    } else {
      onClose();
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="session-modal" onClick={(e) => e.stopPropagation()}>
        <h2>New Session</h2>
        {error && <div className="session-modal-error">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="session-modal-field">
            <label>Label</label>
            <div className="session-modal-presets">
              {PRESET_LABELS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={`session-modal-preset ${label === preset ? "active" : ""}`}
                  onClick={() => setLabel(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Session label"
            />
          </div>

          <div className="session-modal-field">
            <label>Driver</label>
            <select
              value={driverId ?? ""}
              onChange={(e) =>
                setDriverId(e.target.value ? parseInt(e.target.value, 10) : undefined)
              }
            >
              <option value="">No driver</option>
              {drivers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          <div className="session-modal-field">
            <label>Copy setup from</label>
            <select
              value={copySetupFrom ?? ""}
              onChange={(e) =>
                setCopySetupFrom(
                  e.target.value ? parseInt(e.target.value, 10) : undefined,
                )
              }
            >
              <option value="">Start fresh</option>
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label} ({s.session_date})
                  {s.driver_name ? ` - ${s.driver_name}` : ""}
                </option>
              ))}
            </select>
          </div>

          <div className="session-modal-field">
            <label>Notes</label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional notes..."
              rows={3}
            />
          </div>

          <div className="session-modal-actions">
            <button type="submit" disabled={busy || !label.trim()}>
              {busy ? "Creating..." : "Create Session"}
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
