import type { DtcEntry } from "../types/telemetry";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Get a human-readable category for a DTC code */
export function getDtcCategory(code: string): { label: string; color: string } {
  const prefix = code.charAt(0).toUpperCase();
  switch (prefix) {
    case "P":
      return { label: "Powertrain", color: "#ef4444" };
    case "C":
      return { label: "Chassis", color: "#facc15" };
    case "B":
      return { label: "Body", color: "#60a5fa" };
    case "U":
      return { label: "Network", color: "#a78bfa" };
    default:
      return { label: "Unknown", color: "#94a3b8" };
  }
}

/** Get severity info based on the numeric portion of the code */
export function getDtcSeverity(code: string): { label: string; color: string } {
  const prefix = code.charAt(0).toUpperCase();
  if (prefix === "P") {
    // P0xxx = emissions/generic (amber), P1xxx = manufacturer-specific (red)
    const second = code.charAt(1);
    if (second === "0") {
      return { label: "Generic / Emissions", color: "#f59e0b" }; // amber
    }
    return { label: "Manufacturer-specific", color: "#ef4444" }; // red
  }
  // Non-P codes: fall back to category color
  return getDtcCategory(code);
}

/** Format a timestamp as HH:MM:SS */
export function formatDtcTime(timestamp: number): string {
  const d = new Date(timestamp);
  return d.toLocaleTimeString("en-US", { hour12: false });
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

interface DTCPanelProps {
  dtcs: DtcEntry[];
  /** Publish function to send MQTT messages (for clearing DTCs) */
  onClearDtcs: () => void;
  /** Whether MQTT is connected (to enable/disable clear button) */
  isConnected: boolean;
}

export function DTCPanel({ dtcs, onClearDtcs, isConnected }: DTCPanelProps) {
  const clearDisabled = !isConnected || dtcs.length === 0;

  return (
    <div className="dtc-panel">
      {/* Header */}
      <div className="dtc-panel__header">
        <span className="dtc-panel__title">
          Diagnostic Trouble Codes
          {dtcs.length > 0 && (
            <span className="dtc-panel__badge">{dtcs.length}</span>
          )}
        </span>
        <button
          className="dtc-panel__clear-btn"
          disabled={clearDisabled}
          onClick={onClearDtcs}
          aria-label="Clear DTCs"
        >
          Clear
        </button>
      </div>

      {/* Body */}
      {dtcs.length === 0 ? (
        <div className="dtc-panel__empty">No active DTCs</div>
      ) : (
        <ul className="dtc-panel__list">
          {dtcs.map((dtc, idx) => {
            const category = getDtcCategory(dtc.code);
            const severity = getDtcSeverity(dtc.code);
            return (
              <li
                key={`${dtc.code}-${idx}`}
                className="dtc-panel__item"
                style={{ borderLeftColor: category.color }}
              >
                <div className="dtc-panel__item-header">
                  <code
                    className="dtc-panel__code"
                    style={{ color: severity.color }}
                  >
                    {dtc.code}
                  </code>
                  <span
                    className="dtc-panel__category"
                    style={{ color: category.color }}
                  >
                    {category.label}
                  </span>
                </div>
                <div className="dtc-panel__description">{dtc.description}</div>
                <time className="dtc-panel__time">
                  {formatDtcTime(dtc.timestamp)}
                </time>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
