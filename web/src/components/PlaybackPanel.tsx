import type { TelemetrySession, PlaybackState } from "../types/playback";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatSessionDate(dateStr: string): string {
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function formatTime(iso: string | null): string {
  if (!iso) return "--:--:--";
  const d = new Date(iso);
  return d.toLocaleTimeString("en-US", { hour12: false });
}

function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

const SPEED_OPTIONS = [0.5, 1, 2, 4] as const;

interface PlaybackPanelProps {
  sessions: TelemetrySession[];
  state: PlaybackState;
  error: string | null;
  position: number;
  currentTime: string | null;
  onLoadSessions: () => void;
  onSelectSession: (start: string, end: string) => void;
  onPlay: (speed?: number) => void;
  onPause: () => void;
  onStop: () => void;
  onSeek: (position: number) => void;
}

export function PlaybackPanel({
  sessions,
  state,
  error,
  position,
  currentTime,
  onLoadSessions,
  onSelectSession,
  onPlay,
  onPause,
  onStop,
  onSeek,
}: PlaybackPanelProps) {
  const isLoading = state === "loading";
  const isPlaying = state === "playing";
  const canPlay = state === "ready" || state === "paused";
  const canStop = state === "playing" || state === "paused";

  return (
    <div className="playback__panel">
      {/* ── Header ─────────────────────────────── */}
      <div className="playback__header">
        <span className="playback__title">Historical Playback</span>
        <span className="playback__state-badge" data-state={state}>
          {state}
        </span>
      </div>

      {/* ── Error ──────────────────────────────── */}
      {error && <div className="playback__error">{error}</div>}

      {/* ── Session selector ───────────────────── */}
      <div className="playback__sessions">
        <button
          className="playback__load-btn"
          onClick={onLoadSessions}
          disabled={isLoading}
        >
          {isLoading ? "Loading…" : "Load Sessions"}
        </button>

        {sessions.length > 0 && (
          <ul className="playback__session-list">
            {sessions.map((s) => (
              <li key={s.date} className="playback__session-item">
                <button
                  className="playback__session-btn"
                  disabled={isLoading}
                  onClick={() => onSelectSession(s.startTime, s.endTime)}
                >
                  <span className="playback__session-date">
                    {formatSessionDate(s.date)}
                  </span>
                  <span className="playback__session-count">
                    {formatCount(s.sampleCount)} samples
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* ── Transport controls ─────────────────── */}
      <div className="playback__transport">
        <button
          className="playback__btn"
          disabled={!canPlay}
          onClick={() => onPlay()}
          aria-label="Play"
        >
          ▶
        </button>
        <button
          className="playback__btn"
          disabled={!isPlaying}
          onClick={onPause}
          aria-label="Pause"
        >
          ⏸
        </button>
        <button
          className="playback__btn"
          disabled={!canStop}
          onClick={onStop}
          aria-label="Stop"
        >
          ⏹
        </button>
      </div>

      {/* ── Speed selector ─────────────────────── */}
      <div className="playback__speed">
        {SPEED_OPTIONS.map((s) => (
          <button
            key={s}
            className="playback__speed-btn"
            disabled={!canPlay && !isPlaying}
            onClick={() => onPlay(s)}
          >
            {s}x
          </button>
        ))}
      </div>

      {/* ── Timeline scrubber ──────────────────── */}
      <div className="playback__timeline">
        <input
          type="range"
          className="playback__scrubber"
          min={0}
          max={1}
          step={0.001}
          value={position}
          onChange={(e) => onSeek(parseFloat(e.target.value))}
          disabled={state === "idle" || isLoading}
          aria-label="Playback position"
        />
        <span className="playback__time">{formatTime(currentTime)}</span>
      </div>
    </div>
  );
}
