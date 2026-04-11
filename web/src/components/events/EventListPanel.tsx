import type { Event } from "../../types/event";

interface EventListPanelProps {
  events: Event[];
  onNewEvent: () => void;
  onSelectEvent: (id: number) => void;
}

export function EventListPanel({
  events,
  onNewEvent,
  onSelectEvent,
}: EventListPanelProps) {
  return (
    <div className="event-list-panel">
      <div className="event-list-panel-header">
        <h3>Events</h3>
        <button className="event-new-btn" onClick={onNewEvent}>
          New Event
        </button>
      </div>

      <ul className="event-list">
        {events.map((ev) => (
          <li
            key={ev.id}
            className="event-item"
            onClick={() => onSelectEvent(ev.id)}
          >
            <span className="event-item-name">{ev.name}</span>
            {ev.track && (
              <span className="event-item-track">{ev.track}</span>
            )}
            <span className="event-item-dates">
              {ev.start_date} — {ev.end_date}
            </span>
          </li>
        ))}
        {events.length === 0 && (
          <li className="event-list-empty">No events yet</li>
        )}
      </ul>
    </div>
  );
}
