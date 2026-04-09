import "../styles/events.css";
import { ChecklistsPanel } from "../components/ChecklistsPanel";
import type { useEvents } from "../hooks/useEvents";

interface ChecklistsViewProps {
  eventsHook: ReturnType<typeof useEvents>;
}

export function ChecklistsView({ eventsHook }: ChecklistsViewProps) {
  return (
    <div className="events-view">
      <div className="events-view__header">
        <h2>Checklists</h2>
      </div>
      <ChecklistsPanel events={eventsHook.events} />
    </div>
  );
}
