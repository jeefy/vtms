import { useEffect } from "react";
import type { FiredAlert } from "../types/alerts";

interface AlertToastProps {
  toasts: FiredAlert[];
  onDismiss: (id: string) => void;
}

const SEVERITY_COLORS: Record<string, string> = {
  info: "#60a5fa",
  warning: "#facc15",
  critical: "#ef4444",
};

const AUTO_DISMISS_MS = 8_000;

export function AlertToast({ toasts, onDismiss }: AlertToastProps) {
  // Auto-dismiss the oldest toast
  useEffect(() => {
    if (toasts.length === 0) return;
    const oldest = toasts[toasts.length - 1];
    const age = Date.now() - oldest.timestamp;
    const remaining = Math.max(AUTO_DISMISS_MS - age, 100);
    const timer = setTimeout(() => onDismiss(oldest.id), remaining);
    return () => clearTimeout(timer);
  }, [toasts, onDismiss]);

  if (toasts.length === 0) return null;

  return (
    <div className="alert-toast-container">
      {toasts.slice(0, 5).map((toast) => (
        <div
          key={toast.id}
          className={`alert-toast alert-toast--${toast.severity}`}
          style={{ borderLeftColor: SEVERITY_COLORS[toast.severity] }}
          onClick={() => onDismiss(toast.id)}
        >
          <span className="alert-toast__message">{toast.message}</span>
          <span className="alert-toast__value">{toast.value.toFixed(1)}</span>
        </div>
      ))}
    </div>
  );
}
