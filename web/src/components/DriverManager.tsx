import { useState, type FormEvent } from "react";
import type { Driver } from "../types/session";

interface DriverManagerProps {
  drivers: Driver[];
  onCreateDriver: (name: string) => Promise<{ ok: boolean; error?: string }>;
  onDeleteDriver: (id: number) => Promise<{ ok: boolean; error?: string }>;
}

export function DriverManager({
  drivers,
  onCreateDriver,
  onDeleteDriver,
}: DriverManagerProps) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    const result = await onCreateDriver(name.trim());
    if (!result.ok) {
      setError(result.error ?? "Failed to create driver");
    } else {
      setName("");
    }
    setBusy(false);
  };

  const handleDelete = async (id: number) => {
    setBusy(true);
    const result = await onDeleteDriver(id);
    if (!result.ok) {
      setError(result.error ?? "Failed to delete driver");
    }
    setBusy(false);
  };

  return (
    <div className="driver-manager">
      <h3>Drivers</h3>
      {error && <div className="driver-manager-error">{error}</div>}
      <form className="driver-manager-form" onSubmit={handleSubmit}>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Driver name"
          disabled={busy}
        />
        <button type="submit" disabled={busy || !name.trim()}>
          Add
        </button>
      </form>
      <ul className="driver-manager-list">
        {drivers.map((d) => (
          <li key={d.id}>
            <span>{d.name}</span>
            <button
              className="driver-manager-delete"
              onClick={() => handleDelete(d.id)}
              disabled={busy}
              title="Remove driver"
            >
              x
            </button>
          </li>
        ))}
        {drivers.length === 0 && (
          <li className="driver-manager-empty">No drivers yet</li>
        )}
      </ul>
    </div>
  );
}
