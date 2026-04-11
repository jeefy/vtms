import { useState, useEffect, useCallback } from "react";

export type Route =
  | { view: "live" }
  | { view: "race" }
  | { view: "sessions" }
  | { view: "sessions"; sessionId: number }
  | { view: "events" }
  | { view: "events"; eventId: number }
  | { view: "events"; eventId: number; tab: "schedule" | "checklist" | "sessions" }
  | {
      view: "events";
      eventId: number;
      tab: "schedule";
      action: "new";
    }
  | { view: "checklists" }
  | { view: "settings" }
  | { view: "settings"; tab: string }
  | { view: "pitboard" };

export type ViewName = Route["view"];

export function parseHash(hash: string): Route {
  const path = hash.replace(/^#\/?/, "");
  const segments = path.split("/").filter(Boolean);
  const view = segments[0] || "live";

  switch (view) {
    case "race":
      return { view: "race" };
    case "sessions":
      if (segments[1]) {
        const id = parseInt(segments[1], 10);
        if (!isNaN(id)) return { view: "sessions", sessionId: id };
      }
      return { view: "sessions" };
    case "events":
      if (segments[1]) {
        const id = parseInt(segments[1], 10);
        if (!isNaN(id)) {
          const tab = segments[2];
          if (tab === "schedule" || tab === "checklist" || tab === "sessions") {
            if (tab === "schedule" && segments[3] === "new") {
              return { view: "events", eventId: id, tab, action: "new" };
            }
            return { view: "events", eventId: id, tab };
          }
          return { view: "events", eventId: id };
        }
      }
      return { view: "events" };
    case "settings":
      if (segments[1]) return { view: "settings", tab: segments[1] };
      return { view: "settings" };
    case "checklists":
      return { view: "checklists" };
    case "pitboard":
      return { view: "pitboard" };
    default:
      return { view: "live" };
  }
}

export function routeToHash(route: Route): string {
  switch (route.view) {
    case "live":
      return "#/live";
    case "race":
      return "#/race";
    case "sessions":
      if ("sessionId" in route) return `#/sessions/${route.sessionId}`;
      return "#/sessions";
    case "events":
      if ("eventId" in route && "tab" in route) {
        if ("action" in route) {
          return `#/events/${route.eventId}/${route.tab}/${route.action}`;
        }
        return `#/events/${route.eventId}/${route.tab}`;
      }
      if ("eventId" in route) return `#/events/${route.eventId}`;
      return "#/events";
    case "settings":
      if ("tab" in route) return `#/settings/${route.tab}`;
      return "#/settings";
    case "checklists":
      return "#/checklists";
    case "pitboard":
      return "#/pitboard";
  }
}

export function useRouter() {
  const [route, setRoute] = useState<Route>(() =>
    parseHash(window.location.hash),
  );

  useEffect(() => {
    const handleHashChange = () => {
      setRoute(parseHash(window.location.hash));
    };
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  const navigate = useCallback((next: Route) => {
    window.location.hash = routeToHash(next);
  }, []);

  return { route, navigate };
}
