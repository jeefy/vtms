import { useState, useEffect, useCallback } from "react";
import type {
  Event,
  EventDetail,
  ScheduleBlock,
  DriverPlan,
  EventChecklistItem,
  ChecklistTemplate,
  ChecklistTemplateDetail,
} from "../types/event";

const API = import.meta.env.VITE_GOPRO_API_URL ?? "";

export function useEvents() {
  const [events, setEvents] = useState<Event[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchEvents = useCallback(async () => {
    try {
      const res = await fetch(`${API}/api/events`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setEvents(data.events);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchEvents();
  }, [fetchEvents]);

  // ── Event CRUD ────────────────────────────────────────

  const createEvent = useCallback(
    async (data: {
      name: string;
      track?: string;
      startDate: string;
      endDate: string;
      notes?: string;
    }) => {
      try {
        const res = await fetch(`${API}/api/events`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        const event: Event = await res.json();
        await fetchEvents();
        return { ok: true as const, event };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false as const, error: msg };
      }
    },
    [fetchEvents],
  );

  const fetchEventDetail = useCallback(
    async (
      id: number,
    ): Promise<
      { ok: true; detail: EventDetail } | { ok: false; error: string }
    > => {
      try {
        const res = await fetch(`${API}/api/events/${id}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data: EventDetail = await res.json();
        return { ok: true as const, detail: data };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false as const, error: msg };
      }
    },
    [],
  );

  const updateEvent = useCallback(
    async (
      id: number,
      data: Partial<{
        name: string;
        track: string;
        startDate: string;
        endDate: string;
        notes: string;
      }>,
    ) => {
      try {
        const res = await fetch(`${API}/api/events/${id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        const event: Event = await res.json();
        await fetchEvents();
        return { ok: true as const, event };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false as const, error: msg };
      }
    },
    [fetchEvents],
  );

  const deleteEvent = useCallback(
    async (id: number) => {
      try {
        const res = await fetch(`${API}/api/events/${id}`, {
          method: "DELETE",
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        await fetchEvents();
        return { ok: true as const };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false as const, error: msg };
      }
    },
    [fetchEvents],
  );

  // ── Session Linking ───────────────────────────────────

  const linkSession = useCallback(
    async (eventId: number, sessionId: number, sortOrder?: number) => {
      try {
        const res = await fetch(`${API}/api/events/${eventId}/sessions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId, sortOrder }),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        const link = await res.json();
        return { ok: true as const, link };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false as const, error: msg };
      }
    },
    [],
  );

  const unlinkSession = useCallback(
    async (eventId: number, sessionId: number) => {
      try {
        const res = await fetch(
          `${API}/api/events/${eventId}/sessions/${sessionId}`,
          { method: "DELETE" },
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return { ok: true as const };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false as const, error: msg };
      }
    },
    [],
  );

  // ── Schedule Blocks ───────────────────────────────────

  const createScheduleBlock = useCallback(
    async (
      eventId: number,
      data: {
        dayOffset: number;
        startTime: string;
        endTime: string;
        label: string;
        blockType?: string;
        sessionId?: number;
        notes?: string;
        sortOrder?: number;
      },
    ) => {
      try {
        const res = await fetch(`${API}/api/events/${eventId}/schedule`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        const block: ScheduleBlock = await res.json();
        return { ok: true as const, block };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false as const, error: msg };
      }
    },
    [],
  );

  const updateScheduleBlock = useCallback(
    async (
      eventId: number,
      blockId: number,
      data: Partial<{
        dayOffset: number;
        startTime: string;
        endTime: string;
        label: string;
        blockType: string;
        sessionId: number | null;
        notes: string;
        sortOrder: number;
      }>,
    ) => {
      try {
        const res = await fetch(
          `${API}/api/events/${eventId}/schedule/${blockId}`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
          },
        );
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        const block: ScheduleBlock = await res.json();
        return { ok: true as const, block };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false as const, error: msg };
      }
    },
    [],
  );

  const deleteScheduleBlock = useCallback(
    async (eventId: number, blockId: number) => {
      try {
        const res = await fetch(
          `${API}/api/events/${eventId}/schedule/${blockId}`,
          { method: "DELETE" },
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return { ok: true as const };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false as const, error: msg };
      }
    },
    [],
  );

  // ── Driver Plans ──────────────────────────────────────

  const addDriverPlan = useCallback(
    async (
      eventId: number,
      blockId: number,
      data: {
        driverId: number;
        stintOrder: number;
        plannedLaps?: number;
        notes?: string;
      },
    ) => {
      try {
        const res = await fetch(
          `${API}/api/events/${eventId}/schedule/${blockId}/drivers`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
          },
        );
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        const plan: DriverPlan = await res.json();
        return { ok: true as const, plan };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false as const, error: msg };
      }
    },
    [],
  );

  const updateDriverPlan = useCallback(
    async (
      eventId: number,
      blockId: number,
      planId: number,
      data: Partial<{
        driverId: number;
        stintOrder: number;
        plannedLaps: number | null;
        notes: string;
      }>,
    ) => {
      try {
        const res = await fetch(
          `${API}/api/events/${eventId}/schedule/${blockId}/drivers/${planId}`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
          },
        );
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        const plan: DriverPlan = await res.json();
        return { ok: true as const, plan };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false as const, error: msg };
      }
    },
    [],
  );

  const deleteDriverPlan = useCallback(
    async (eventId: number, blockId: number, planId: number) => {
      try {
        const res = await fetch(
          `${API}/api/events/${eventId}/schedule/${blockId}/drivers/${planId}`,
          { method: "DELETE" },
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return { ok: true as const };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false as const, error: msg };
      }
    },
    [],
  );

  // ── Checklist ─────────────────────────────────────────

  const addChecklistItem = useCallback(
    async (
      eventId: number,
      data: { label: string; category?: string; sortOrder?: number },
    ) => {
      try {
        const res = await fetch(`${API}/api/events/${eventId}/checklist`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        const item: EventChecklistItem = await res.json();
        return { ok: true as const, item };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false as const, error: msg };
      }
    },
    [],
  );

  const updateChecklistItem = useCallback(
    async (
      eventId: number,
      itemId: number,
      data: Partial<{
        label: string;
        category: string;
        checked: boolean;
        checkedBy: string;
        sortOrder: number;
      }>,
    ) => {
      try {
        const res = await fetch(
          `${API}/api/events/${eventId}/checklist/${itemId}`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
          },
        );
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        const item: EventChecklistItem = await res.json();
        return { ok: true as const, item };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false as const, error: msg };
      }
    },
    [],
  );

  const deleteChecklistItem = useCallback(
    async (eventId: number, itemId: number) => {
      try {
        const res = await fetch(
          `${API}/api/events/${eventId}/checklist/${itemId}`,
          { method: "DELETE" },
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return { ok: true as const };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false as const, error: msg };
      }
    },
    [],
  );

  const populateFromTemplate = useCallback(
    async (eventId: number, templateId: number) => {
      try {
        const res = await fetch(
          `${API}/api/events/${eventId}/checklist/from-template`,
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
        const data = await res.json();
        return {
          ok: true as const,
          items: data.items as EventChecklistItem[],
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false as const, error: msg };
      }
    },
    [],
  );

  // ── Templates ─────────────────────────────────────────

  const fetchTemplates = useCallback(async () => {
    try {
      const res = await fetch(`${API}/api/checklist-templates`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return {
        ok: true as const,
        templates: data.templates as ChecklistTemplate[],
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false as const, error: msg };
    }
  }, []);

  const createTemplate = useCallback(async (name: string) => {
    try {
      const res = await fetch(`${API}/api/checklist-templates`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      const template: ChecklistTemplate = await res.json();
      return { ok: true as const, template };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false as const, error: msg };
    }
  }, []);

  const fetchTemplateDetail = useCallback(
    async (
      id: number,
    ): Promise<
      | { ok: true; detail: ChecklistTemplateDetail }
      | { ok: false; error: string }
    > => {
      try {
        const res = await fetch(`${API}/api/checklist-templates/${id}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data: ChecklistTemplateDetail = await res.json();
        return { ok: true as const, detail: data };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false as const, error: msg };
      }
    },
    [],
  );

  const deleteTemplate = useCallback(async (id: number) => {
    try {
      const res = await fetch(`${API}/api/checklist-templates/${id}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { ok: true as const };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false as const, error: msg };
    }
  }, []);

  const addTemplateItem = useCallback(
    async (
      templateId: number,
      data: { label: string; category?: string; sortOrder?: number },
    ) => {
      try {
        const res = await fetch(
          `${API}/api/checklist-templates/${templateId}/items`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
          },
        );
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        const item = await res.json();
        return { ok: true as const, item };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false as const, error: msg };
      }
    },
    [],
  );

  const updateTemplateItem = useCallback(
    async (
      templateId: number,
      itemId: number,
      data: Partial<{ label: string; category: string; sortOrder: number }>,
    ) => {
      try {
        const res = await fetch(
          `${API}/api/checklist-templates/${templateId}/items/${itemId}`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
          },
        );
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        const item = await res.json();
        return { ok: true as const, item };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false as const, error: msg };
      }
    },
    [],
  );

  const deleteTemplateItem = useCallback(
    async (templateId: number, itemId: number) => {
      try {
        const res = await fetch(
          `${API}/api/checklist-templates/${templateId}/items/${itemId}`,
          { method: "DELETE" },
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return { ok: true as const };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false as const, error: msg };
      }
    },
    [],
  );

  return {
    events,
    loading,
    error,
    createEvent,
    fetchEventDetail,
    updateEvent,
    deleteEvent,
    linkSession,
    unlinkSession,
    createScheduleBlock,
    updateScheduleBlock,
    deleteScheduleBlock,
    addDriverPlan,
    updateDriverPlan,
    deleteDriverPlan,
    addChecklistItem,
    updateChecklistItem,
    deleteChecklistItem,
    populateFromTemplate,
    fetchTemplates,
    createTemplate,
    fetchTemplateDetail,
    deleteTemplate,
    addTemplateItem,
    updateTemplateItem,
    deleteTemplateItem,
    refresh: fetchEvents,
  };
}
