import { createContext, useContext, useState, useCallback, type ReactNode } from "react";

interface ActiveEventContextValue {
  activeEventId: number | null;
  setActiveEventId: (id: number | null) => void;
}

const ActiveEventContext = createContext<ActiveEventContextValue>({
  activeEventId: null,
  setActiveEventId: () => {},
});

const STORAGE_KEY = "vtms-active-event-id";

export function ActiveEventProvider({ children }: { children: ReactNode }) {
  const [activeEventId, setActiveEventIdState] = useState<number | null>(() => {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored !== null) {
      const id = parseInt(stored, 10);
      return Number.isNaN(id) ? null : id;
    }
    return null;
  });

  const setActiveEventId = useCallback((id: number | null) => {
    setActiveEventIdState(id);
    if (id !== null) {
      localStorage.setItem(STORAGE_KEY, String(id));
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  }, []);

  return (
    <ActiveEventContext.Provider value={{ activeEventId, setActiveEventId }}>
      {children}
    </ActiveEventContext.Provider>
  );
}

export function useActiveEvent() {
  return useContext(ActiveEventContext);
}
