import { useEffect, useMemo, useState } from "react";
import "../styles/events.css";
import { useRoute } from "../contexts/RouterContext";
import { useActiveEvent } from "../contexts/ActiveEventContext";
import { EventDetail } from "../components/events/EventDetail";
import { EventModal } from "../components/events/EventModal";
import type { EventDetail as EventDetailType } from "../types/event";
import type { useEvents } from "../hooks/useEvents";

interface EventsViewProps {
  eventsHook: ReturnType<typeof useEvents>;
}

export function EventsView({ eventsHook }: EventsViewProps) {
  const { route, navigate } = useRoute();
  const { activeEventId, setActiveEventId } = useActiveEvent();
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [activeEventDetail, setActiveEventDetail] = useState<EventDetailType | null>(null);

  // Use activeEventId as the viewed event — single source of truth
  const eventViewId = activeEventId;
  const setEventViewId = (id: number | null) => setActiveEventId(id);

  // Deep link: if route has eventId, auto-open that event
  useEffect(() => {
    if (route.view === "events" && "eventId" in route) {
      setActiveEventId(route.eventId);
    }
  }, [route, setActiveEventId]);

  useEffect(() => {
    let cancelled = false;

    if (activeEventId === null) {
      setActiveEventDetail(null);
      return;
    }

    eventsHook.fetchEventDetail(activeEventId).then((result) => {
      if (cancelled) return;
      if (result.ok) {
        setActiveEventDetail(result.detail);
      } else {
        setActiveEventDetail(null);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [activeEventId, eventsHook.fetchEventDetail]);

  const activeEventTodayPreview = useMemo(() => {
    if (!activeEventDetail) return "";

    const eventStart = new Date(`${activeEventDetail.start_date}T00:00:00`);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const dayOffset = Math.floor((today.getTime() - eventStart.getTime()) / 86400000);

    const blocks = activeEventDetail.schedule
      .filter((block) => block.day_offset === dayOffset)
      .sort((a, b) => {
        if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
        return a.start_time.localeCompare(b.start_time);
      });

    if (blocks.length === 0) return "No blocks scheduled today";

    const preview = blocks
      .slice(0, 2)
      .map((block) => `${block.start_time} ${block.label}`)
      .join(" • ");

    if (blocks.length > 2) {
      return `${preview} • +${blocks.length - 2} more`;
    }

    return preview;
  }, [activeEventDetail]);

  const handleCreateEvent = async (data: {
    name: string;
    track?: string;
    startDate: string;
    endDate: string;
    notes?: string;
  }) => {
    const result = await eventsHook.createEvent(data);
    return result;
  };

  return (
    <div className="events-view">
      <div className="events-view__header">
        <h2>Events</h2>
        <button
          className="events-view__create-btn"
          onClick={() => setShowCreateModal(true)}
        >
          + New Event
        </button>
      </div>

      {/* Event list */}
      <div className="events-view__list">
        {eventsHook.loading && <p className="events-view__loading">Loading events...</p>}
        {eventsHook.error && <p className="events-view__error">Error: {eventsHook.error}</p>}
        {!eventsHook.loading && eventsHook.events.length === 0 && (
          <p className="events-view__empty">No events yet. Create one to get started.</p>
        )}
        {eventsHook.events.map((event) => (
          <div
            key={event.id}
            className={`events-view__event-card ${eventViewId === event.id ? "events-view__event-card--active" : ""}`}
            onClick={() => setEventViewId(event.id)}
          >
            <div className="events-view__event-info">
              <strong className="events-view__event-name">{event.name}</strong>
              {event.track && (
                <span className="events-view__event-track">{event.track}</span>
              )}
              <span className="events-view__event-dates">
                {event.start_date} — {event.end_date}
              </span>
              {event.id === activeEventId && (
                <div className="events-view__event-schedule-hint">
                  <button
                    type="button"
                    className="events-view__schedule-badge"
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate({ view: "events", eventId: event.id, tab: "schedule" });
                    }}
                  >
                    View Schedule
                  </button>
                  <span className="events-view__event-schedule-preview">{activeEventTodayPreview}</span>
                </div>
              )}
            </div>
            <div className="events-view__event-actions">
              <button
                className="events-view__schedule-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  setEventViewId(event.id);
                  navigate({ view: "events", eventId: event.id, tab: "schedule" });
                }}
              >
                Edit Schedule
              </button>
              <button
                className="events-view__delete-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  eventsHook.deleteEvent(event.id);
                }}
                title="Delete event"
              >
                &times;
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Inline EventDetail when event selected */}
      {eventViewId !== null && (
        <div className="events-view__detail">
          <EventDetail
            eventId={eventViewId}
            onClose={() => setEventViewId(null)}
          />
        </div>
      )}

      {/* Create event modal */}
      {showCreateModal && (
        <EventModal
          onSave={handleCreateEvent}
          onClose={() => setShowCreateModal(false)}
        />
      )}
    </div>
  );
}
