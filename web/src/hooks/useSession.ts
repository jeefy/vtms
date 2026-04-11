import { useState, useEffect, useCallback } from "react";
import type {
  Session,
  SessionDetail,
  SetupEntry,
  SessionComparison,
} from "../types/session";
import type { GpsTracePoint } from "../types/session";

const API = import.meta.env.VITE_GOPRO_API_URL ?? "";

export function useSession() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [activeSession, setActiveSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchSessions = useCallback(async () => {
    try {
      const res = await fetch(`${API}/api/sessions`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setSessions(data.sessions);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSessions();
  }, [fetchSessions]);

  const createSession = useCallback(
    async (
      label: string,
      driverId?: number,
      copySetupFrom?: number,
      notes?: string,
    ) => {
      try {
        const res = await fetch(`${API}/api/sessions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ label, driverId, copySetupFrom, notes }),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        const session: Session = await res.json();
        // Set as active and refresh list
        setActiveSession(session);
        await fetchSessions();
        return { ok: true as const, session };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false as const, error: msg };
      }
    },
    [fetchSessions],
  );

  const endSession = useCallback(
    async (id: number) => {
      try {
        const res = await fetch(`${API}/api/sessions/${id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endedAt: new Date().toISOString() }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        if (activeSession?.id === id) {
          setActiveSession(null);
        }
        await fetchSessions();
        return { ok: true as const };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false as const, error: msg };
      }
    },
    [fetchSessions, activeSession],
  );

  const saveSetup = useCallback(async (sessionId: number, entries: SetupEntry[]) => {
    try {
      const res = await fetch(`${API}/api/sessions/${sessionId}/setup`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entries: entries.map((e) => ({
            category: e.category,
            parameter: e.parameter,
            value: e.value,
            unit: e.unit,
            sortOrder: e.sort_order,
          })),
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return { ok: true as const, entries: data.setup_entries as SetupEntry[] };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false as const, error: msg };
    }
  }, []);

  const fetchSessionDetail = useCallback(async (id: number) => {
    try {
      const res = await fetch(`${API}/api/sessions/${id}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: SessionDetail = await res.json();
      return { ok: true as const, detail: data };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false as const, error: msg };
    }
  }, []);

  const compareSession = useCallback(async (idA: number, idB: number) => {
    try {
      const res = await fetch(`${API}/api/sessions/${idA}/compare/${idB}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: SessionComparison = await res.json();
      return { ok: true as const, comparison: data };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false as const, error: msg };
    }
  }, []);

  const persistLap = useCallback(
    async (
      sessionId: number,
      lap: {
        lapNumber: number;
        durationMs: number;
        startTime: string;
        endTime: string;
        deltaMs: number | null;
        gpsTrace: GpsTracePoint[] | null;
      },
    ) => {
      try {
        const res = await fetch(`${API}/api/sessions/${sessionId}/laps`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(lap),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        // Refresh session list to update lap counts
        await fetchSessions();
        return { ok: true as const };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false as const, error: msg };
      }
    },
    [fetchSessions],
  );

  const deleteSession = useCallback(
    async (id: number) => {
      try {
        const res = await fetch(`${API}/api/sessions/${id}`, { method: "DELETE" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        if (activeSession?.id === id) {
          setActiveSession(null);
        }
        await fetchSessions();
        return { ok: true as const };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false as const, error: msg };
      }
    },
    [fetchSessions, activeSession],
  );

  return {
    sessions,
    activeSession,
    loading,
    error,
    createSession,
    endSession,
    saveSetup,
    fetchSessionDetail,
    compareSession,
    persistLap,
    deleteSession,
    refresh: fetchSessions,
  };
}
