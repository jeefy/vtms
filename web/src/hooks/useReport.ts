import { useState, useEffect, useCallback } from "react";
import type { SessionReport, SectorTime, TrendEntry } from "../types/analysis";

const API = import.meta.env.VITE_GOPRO_API_URL ?? "";

/** Fetches and caches the full report for a session. */
export function useReport(sessionId: number | null) {
  const [report, setReport] = useState<SessionReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchReport = useCallback(async () => {
    if (sessionId === null) {
      setReport(null);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API}/api/sessions/${sessionId}/report`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: SessionReport = await res.json();
      setReport(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  return { report, loading, error, refresh: fetchReport };
}

/** Manages sector computation and retrieval for a session. */
export function useSectors(sessionId: number | null) {
  const [sectors, setSectors] = useState<Record<number, SectorTime[]>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchSectors = useCallback(async () => {
    if (sessionId === null) return;

    try {
      const res = await fetch(`${API}/api/sessions/${sessionId}/sectors`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setSectors(data.sectors ?? {});
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [sessionId]);

  const computeSectors = useCallback(
    async (sectorCount?: number) => {
      if (sessionId === null) return;

      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`${API}/api/sessions/${sessionId}/sectors`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sectorCount }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        setSectors(data.sectors ?? {});
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [sessionId],
  );

  useEffect(() => {
    fetchSectors();
  }, [fetchSectors]);

  return { sectors, loading, error, computeSectors, refresh: fetchSectors };
}

/** Fetches cross-session trend data. */
export function useTrends(driverId?: number | null, limit?: number) {
  const [trends, setTrends] = useState<TrendEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchTrends = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (driverId) params.set("driverId", String(driverId));
      if (limit) params.set("limit", String(limit));
      const res = await fetch(`${API}/api/sessions/trends?${params}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setTrends(data.trends ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [driverId, limit]);

  useEffect(() => {
    fetchTrends();
  }, [fetchTrends]);

  return { trends, loading, error, refresh: fetchTrends };
}
