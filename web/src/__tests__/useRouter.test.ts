import { describe, it, expect } from "vitest";
import { parseHash, routeToHash, type Route } from "../hooks/useRouter";

describe("parseHash", () => {
  it('parses empty string to { view: "live" }', () => {
    expect(parseHash("")).toEqual({ view: "live" });
  });

  it('parses "#/" to { view: "live" }', () => {
    expect(parseHash("#/")).toEqual({ view: "live" });
  });

  it('parses "#/live" to { view: "live" }', () => {
    expect(parseHash("#/live")).toEqual({ view: "live" });
  });

  it('parses "#/race" to { view: "race" }', () => {
    expect(parseHash("#/race")).toEqual({ view: "race" });
  });

  it('parses "#/sessions" to { view: "sessions" }', () => {
    expect(parseHash("#/sessions")).toEqual({ view: "sessions" });
  });

  it('parses "#/sessions/42" to { view: "sessions", sessionId: 42 }', () => {
    expect(parseHash("#/sessions/42")).toEqual({ view: "sessions", sessionId: 42 });
  });

  it('parses "#/events" to { view: "events" }', () => {
    expect(parseHash("#/events")).toEqual({ view: "events" });
  });

  it('parses "#/events/7" to { view: "events", eventId: 7 }', () => {
    expect(parseHash("#/events/7")).toEqual({ view: "events", eventId: 7 });
  });

  it('parses "#/events/7/schedule" to { view: "events", eventId: 7, tab: "schedule" }', () => {
    expect(parseHash("#/events/7/schedule")).toEqual({ view: "events", eventId: 7, tab: "schedule" });
  });

  it('parses "#/events/7/checklist" to { view: "events", eventId: 7, tab: "checklist" }', () => {
    expect(parseHash("#/events/7/checklist")).toEqual({ view: "events", eventId: 7, tab: "checklist" });
  });

  it('parses "#/events/7/sessions" to { view: "events", eventId: 7, tab: "sessions" }', () => {
    expect(parseHash("#/events/7/sessions")).toEqual({ view: "events", eventId: 7, tab: "sessions" });
  });

  it('parses "#/events/7/unknown-tab" as no tab (falls back to eventId-only route)', () => {
    expect(parseHash("#/events/7/unknown-tab")).toEqual({ view: "events", eventId: 7 });
  });

  it('parses "#/settings" to { view: "settings" }', () => {
    expect(parseHash("#/settings")).toEqual({ view: "settings" });
  });

  it('parses "#/settings/gauges" to { view: "settings", tab: "gauges" }', () => {
    expect(parseHash("#/settings/gauges")).toEqual({ view: "settings", tab: "gauges" });
  });

  it('parses "#/pitboard" to { view: "pitboard" }', () => {
    expect(parseHash("#/pitboard")).toEqual({ view: "pitboard" });
  });

  it('parses "#/unknown" to { view: "live" } (fallback)', () => {
    expect(parseHash("#/unknown")).toEqual({ view: "live" });
  });
});

describe("routeToHash", () => {
  it('converts { view: "live" } to "#/live"', () => {
    expect(routeToHash({ view: "live" })).toBe("#/live");
  });

  it('converts { view: "race" } to "#/race"', () => {
    expect(routeToHash({ view: "race" })).toBe("#/race");
  });

  it('converts { view: "sessions" } to "#/sessions"', () => {
    expect(routeToHash({ view: "sessions" })).toBe("#/sessions");
  });

  it('converts { view: "sessions", sessionId: 42 } to "#/sessions/42"', () => {
    expect(routeToHash({ view: "sessions", sessionId: 42 })).toBe("#/sessions/42");
  });

  it('converts { view: "events" } to "#/events"', () => {
    expect(routeToHash({ view: "events" })).toBe("#/events");
  });

  it('converts { view: "events", eventId: 7 } to "#/events/7"', () => {
    expect(routeToHash({ view: "events", eventId: 7 })).toBe("#/events/7");
  });

  it('converts { view: "events", eventId: 7, tab: "schedule" } to "#/events/7/schedule"', () => {
    expect(routeToHash({ view: "events", eventId: 7, tab: "schedule" })).toBe("#/events/7/schedule");
  });

  it('converts { view: "events", eventId: 7, tab: "checklist" } to "#/events/7/checklist"', () => {
    expect(routeToHash({ view: "events", eventId: 7, tab: "checklist" })).toBe("#/events/7/checklist");
  });

  it('converts { view: "settings" } to "#/settings"', () => {
    expect(routeToHash({ view: "settings" })).toBe("#/settings");
  });

  it('converts { view: "settings", tab: "gauges" } to "#/settings/gauges"', () => {
    expect(routeToHash({ view: "settings", tab: "gauges" })).toBe("#/settings/gauges");
  });

  it('converts { view: "pitboard" } to "#/pitboard"', () => {
    expect(routeToHash({ view: "pitboard" })).toBe("#/pitboard");
  });
});

describe("round-trip: parseHash(routeToHash(route))", () => {
  const routes: Route[] = [
    { view: "live" },
    { view: "race" },
    { view: "sessions" },
    { view: "sessions", sessionId: 42 },
    { view: "events" },
    { view: "events", eventId: 7 },
    { view: "events", eventId: 7, tab: "schedule" },
    { view: "events", eventId: 7, tab: "checklist" },
    { view: "events", eventId: 7, tab: "sessions" },
    { view: "settings" },
    { view: "settings", tab: "gauges" },
    { view: "pitboard" },
  ];

  routes.forEach((route) => {
    it(`round-trips ${JSON.stringify(route)}`, () => {
      expect(parseHash(routeToHash(route))).toEqual(route);
    });
  });
});
