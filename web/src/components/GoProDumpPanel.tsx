import type { GoProDumpState } from "../hooks/useGoProDump";
import "../styles/gopro-dump.css";

interface GoProDumpPanelProps {
  state: GoProDumpState;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function GoProDumpPanel({ state }: GoProDumpPanelProps) {
  const { status, progress, result } = state;

  if (status === "idle") {
    return (
      <div className="gopro-dump gopro-dump--idle">
        <span className="gopro-dump__icon">🎬</span>
        <span className="gopro-dump__text">No GoPro card detected</span>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="gopro-dump gopro-dump--error">
        <span className="gopro-dump__icon">🎬</span>
        <span className="gopro-dump__text">
          GoPro dump failed{result?.message ? `: ${result.message}` : ""}
        </span>
      </div>
    );
  }

  if (status === "done") {
    const parts: string[] = [];
    if (result?.copied) parts.push(`${result.copied} files`);
    if (result?.recordings) parts.push(`${result.recordings} recordings`);
    if (result?.gps_points) parts.push(`${result.gps_points} GPS points`);
    return (
      <div className="gopro-dump gopro-dump--done">
        <span className="gopro-dump__icon">🎬</span>
        <span className="gopro-dump__text">
          Dump complete{parts.length > 0 ? ` — ${parts.join(", ")}` : ""}
        </span>
      </div>
    );
  }

  // Running states: transferring, preprocessing, cleaning
  const labels: Record<string, string> = {
    transferring: "Copying files",
    preprocessing: "Merging & extracting GPS",
    cleaning: "Clearing SD card",
  };

  const label = labels[status] ?? status;
  let detail = "";

  if (status === "transferring" && progress.done != null && progress.total != null) {
    detail = `${progress.done} / ${progress.total}`;
    if (progress.bytes != null) detail += ` (${formatBytes(progress.bytes)})`;
  }

  const pct = progress.done != null && progress.total != null && progress.total > 0
    ? Math.round((progress.done / progress.total) * 100)
    : null;

  return (
    <div className="gopro-dump gopro-dump--running">
      <span className="gopro-dump__icon">🎬</span>
      <div className="gopro-dump__body">
        <span className="gopro-dump__text">{label}{detail ? ` — ${detail}` : ""}</span>
        {pct != null && (
          <div className="gopro-dump__bar">
            <div className="gopro-dump__bar-fill" style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>
    </div>
  );
}
