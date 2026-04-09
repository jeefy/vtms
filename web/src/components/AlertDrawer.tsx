import { AlertPanel } from "./AlertPanel";
import type { FiredAlert } from "../types/alerts";

interface AlertDrawerProps {
  open: boolean;
  alerts: FiredAlert[];
  onAcknowledge: (id: string) => void;
  onClear: () => void;
  onClose: () => void;
}

export function AlertDrawer({
  open,
  alerts,
  onAcknowledge,
  onClear,
  onClose,
}: AlertDrawerProps) {
  return (
    <div className={`alert-drawer ${open ? "alert-drawer--open" : ""}`}>
      <div className="alert-drawer__header">
        <span className="alert-drawer__title">Alert History</span>
        <button
          className="alert-drawer__close"
          onClick={onClose}
          aria-label="Close alert drawer"
          type="button"
        >
          ✕
        </button>
      </div>
      <div className="alert-drawer__body">
        <AlertPanel alerts={alerts} onAcknowledge={onAcknowledge} onClear={onClear} />
      </div>
    </div>
  );
}
