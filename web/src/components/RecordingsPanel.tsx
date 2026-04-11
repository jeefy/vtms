import { useState, useEffect, useCallback } from "react";

interface Recording {
  name: string;
  size: number;
  modified: string;
}

interface RecordingsPanelProps {
  serverUrl: string;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function RecordingsPanel({ serverUrl }: RecordingsPanelProps) {
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const handleDelete = useCallback(async (name: string) => {
    try {
      const res = await fetch(
        `${serverUrl}/api/recordings/${encodeURIComponent(name)}`,
        { method: "DELETE" },
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setRecordings((prev) => prev.filter((r) => r.name !== name));
      if (selected === name) setSelected(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    }
  }, [serverUrl, selected]);

  const fetchRecordings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${serverUrl}/api/recordings`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setRecordings(data.recordings ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  }, [serverUrl]);

  useEffect(() => {
    fetchRecordings();
  }, [fetchRecordings]);

  return (
    <div className="recordings-panel">
      <div className="recordings-panel__header">
        <h3 className="recordings-panel__title">Recordings</h3>
        <button
          className="recordings-panel__refresh"
          onClick={fetchRecordings}
          disabled={loading}
        >
          {loading ? "Loading…" : "Refresh"}
        </button>
      </div>

      {error && (
        <div className="recordings-panel__error">{error}</div>
      )}

      {recordings.length === 0 && !loading && !error && (
        <div className="recordings-panel__empty">No recordings found</div>
      )}

      {selected && (
        <div className="recordings-panel__player">
          <div className="recordings-panel__player-name">{selected}</div>
          <audio
            src={`${serverUrl}/api/recordings/${encodeURIComponent(selected)}`}
            controls
            autoPlay
            className="recordings-panel__audio"
          />
        </div>
      )}

      <ul className="recordings-panel__list">
        {recordings.map((rec) => (
          <li
            key={rec.name}
            className={`recordings-panel__item ${selected === rec.name ? "recordings-panel__item--selected" : ""}`}
            onClick={() => setSelected(selected === rec.name ? null : rec.name)}
          >
            <span className="recordings-panel__name">{rec.name}</span>
            <span className="recordings-panel__meta">
              {formatSize(rec.size)} · {formatDate(rec.modified)}
            </span>
            <button
              className="recordings-panel__delete-btn"
              onClick={(e) => {
                e.stopPropagation();
                handleDelete(rec.name);
              }}
              title="Delete recording"
            >
              ✕
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
