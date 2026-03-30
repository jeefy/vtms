import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from "react";
import type { Event } from "../types/event";

interface ActiveEventContextValue {
  activeEvent: Event | null;
  setActiveEvent: (event: Event | null) => void;
}

const ActiveEventContext = createContext<ActiveEventContextValue>({
  activeEvent: null,
  setActiveEvent: () => {},
});

const STORAGE_KEY = "vtms-active-event-id";

interface ActiveEventProviderProps {
  events: Event[];
  children: ReactNode;
}

export function ActiveEventProvider({ events, children }: ActiveEventProviderProps) {
  const [activeEvent, setActiveEventState] = useState<Event | null>(null);

  // On mount, try to restore from localStorage
  useEffect(() => {
    const storedId = localStorage.getItem(STORAGE_KEY);
    if (storedId !== null) {
      const id = parseInt(storedId, 10);
      const found = events.find((e) => e.id === id) ?? null;
      setActiveEventState(found);
    }
  }, [events]);

  const setActiveEvent = useCallback(
    (event: Event | null) => {
      setActiveEventState(event);
      if (event) {
        localStorage.setItem(STORAGE_KEY, String(event.id));
      } else {
        localStorage.removeItem(STORAGE_KEY);
      }
    },
    [],
  );

  return (
    <ActiveEventContext.Provider value={{ activeEvent, setActiveEvent }}>
      {children}
    </ActiveEventContext.Provider>
  );
}

export function useActiveEvent() {
  return useContext(ActiveEventContext);
}
