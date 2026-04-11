import { useEffect, useRef, useState, useCallback } from "react";
import type { TranscriptionLine } from "../types/sdr";

interface TranscriptionLogProps {
  /** Transcription lines to display */
  lines: TranscriptionLine[];
  /** Callback to clear all transcription lines */
  onClear?: () => void;
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

/**
 * Scrolling log of transcription lines with timestamps.
 *
 * Auto-scrolls to bottom when new entries arrive (unless the user has scrolled up).
 * Shows a "Scroll to bottom" button and line count when auto-scroll is paused.
 * Uses `role="log"` for accessibility.
 */
export function TranscriptionLog({ lines, onClear }: TranscriptionLogProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [autoScroll, setAutoScroll] = useState(true);

  const scrollToBottom = useCallback(() => {
    const el = containerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
    setAutoScroll(true);
  }, []);

  const handleScroll = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
    setAutoScroll(atBottom);
  }, []);

  useEffect(() => {
    if (autoScroll) {
      const el = containerRef.current;
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
    }
  }, [lines.length, autoScroll]);

  return (
    <div className="transcription-log-container">
      <div className="transcription-log__header">
        <span className="transcription-log__title">Transcriptions</span>
        <span className="transcription-log__count">
          {lines.length > 0 ? `${lines.length} line${lines.length !== 1 ? "s" : ""}` : ""}
        </span>
        {onClear && lines.length > 0 && (
          <button
            className="transcription-log__clear-btn"
            onClick={onClear}
            aria-label="Clear transcriptions"
            title="Clear transcriptions"
          >
            Clear
          </button>
        )}
      </div>
      <div
        className="transcription-log"
        role="log"
        aria-label="Radio transcriptions"
        ref={containerRef}
        onScroll={handleScroll}
      >
        {lines.length === 0 ? (
          <div className="transcription-log__empty">No transcriptions yet</div>
        ) : (
          lines.map((line, i) => (
            <div className="transcription-log__entry" key={`${line.timestamp}-${i}`}>
              <span className="transcription-log__time">{formatTime(line.timestamp)}</span>
              <span className="transcription-log__text">{line.text}</span>
            </div>
          ))
        )}
      </div>
      {!autoScroll && (
        <button
          className="transcription-log__scroll-btn"
          onClick={scrollToBottom}
          aria-label="Scroll to bottom"
        >
          ↓ Scroll to bottom
        </button>
      )}
    </div>
  );
}
