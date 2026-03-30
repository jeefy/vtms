import { useState, useEffect, useCallback } from "react";
import type {
  ChecklistRun,
  ChecklistRunDetail,
  ChecklistTemplate,
  EventChecklistItem,
} from "../types/event";

const API = import.meta.env.VITE_GOPRO_API_URL ?? "";

export function useChecklists(eventId: number | null) {
  const [runs, setRuns] = useState<ChecklistRunDetail[]>([]);
  const [templates, setTemplates] = useState<ChecklistTemplate[]>([]);
  const [loading, setLoading] = useState(false);

  // Fetch all runs (with items) for the active event
  const fetchRuns = useCallback(async (eid: number) => {
    try {
      const res = await fetch(`${API}/api/events/${eid}/checklist-runs`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const summaryRuns: ChecklistRun[] = data.runs;

      // Fetch items for each run
      const detailed: ChecklistRunDetail[] = await Promise.all(
        summaryRuns.map(async (run) => {
          const itemsRes = await fetch(
            `${API}/api/events/${eid}/checklist-runs/${run.id}`,
          );
          if (!itemsRes.ok) return { ...run, items: [] };
          const detail = await itemsRes.json();
          return detail as ChecklistRunDetail;
        }),
      );
      setRuns(detailed);
    } catch {
      setRuns([]);
    }
  }, []);

  const fetchTemplates = useCallback(async () => {
    try {
      const res = await fetch(`${API}/api/checklist-templates`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setTemplates(data.templates);
    } catch {
      setTemplates([]);
    }
  }, []);

  // Auto-refresh when eventId changes
  useEffect(() => {
    if (eventId === null) {
      setRuns([]);
      return;
    }
    setLoading(true);
    Promise.all([fetchRuns(eventId), fetchTemplates()]).finally(() =>
      setLoading(false),
    );
  }, [eventId, fetchRuns, fetchTemplates]);

  // Start a new run from a template
  const startRun = useCallback(
    async (templateId: number) => {
      if (eventId === null) return { ok: false as const, error: "No active event" };
      try {
        const res = await fetch(
          `${API}/api/events/${eventId}/checklist-runs`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ templateId }),
          },
        );
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        const run: ChecklistRunDetail = await res.json();
        setRuns((prev) => [run, ...prev]);
        return { ok: true as const, run };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false as const, error: msg };
      }
    },
    [eventId],
  );

  // Toggle a checklist item
  const toggleItem = useCallback(
    async (itemId: number, checked: boolean) => {
      if (eventId === null) return { ok: false as const, error: "No active event" };
      try {
        const res = await fetch(
          `${API}/api/events/${eventId}/checklist/${itemId}`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ checked }),
          },
        );
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        const updated: EventChecklistItem = await res.json();
        setRuns((prev) =>
          prev.map((run) => ({
            ...run,
            items: run.items.map((item) =>
              item.id === updated.id ? updated : item,
            ),
          })),
        );
        return { ok: true as const, item: updated };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false as const, error: msg };
      }
    },
    [eventId],
  );

  // Sign off a run
  const signOff = useCallback(
    async (runId: number, signedOffBy: string) => {
      if (eventId === null) return { ok: false as const, error: "No active event" };
      try {
        const res = await fetch(
          `${API}/api/events/${eventId}/checklist-runs/${runId}/sign-off`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ signedOffBy }),
          },
        );
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        const updated: ChecklistRun = await res.json();
        setRuns((prev) =>
          prev.map((run) =>
            run.id === updated.id ? { ...run, ...updated } : run,
          ),
        );
        return { ok: true as const, run: updated };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false as const, error: msg };
      }
    },
    [eventId],
  );

  // Delete a run
  const deleteRun = useCallback(
    async (runId: number) => {
      if (eventId === null) return { ok: false as const, error: "No active event" };
      try {
        const res = await fetch(
          `${API}/api/events/${eventId}/checklist-runs/${runId}`,
          { method: "DELETE" },
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        setRuns((prev) => prev.filter((r) => r.id !== runId));
        return { ok: true as const };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false as const, error: msg };
      }
    },
    [eventId],
  );

  // Refresh
  const refresh = useCallback(() => {
    if (eventId !== null) {
      fetchRuns(eventId);
      fetchTemplates();
    }
  }, [eventId, fetchRuns, fetchTemplates]);

  return {
    runs,
    templates,
    loading,
    startRun,
    toggleItem,
    signOff,
    deleteRun,
    refresh,
  };
}
