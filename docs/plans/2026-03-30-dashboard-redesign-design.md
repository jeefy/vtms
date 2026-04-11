# VTMS Dashboard Redesign — Design Document

**Date:** 2026-03-30
**Status:** Approved

## Problem

The VTMS web dashboard crams everything onto one screen: live telemetry gauges, camera, map, SDR radio, lap timer, DTCs, firmware status, alerts, sessions, strategy, and checklists — all visible simultaneously in a dense CSS grid. This worked when the app had three panels; it does not work with twelve.

Specific pain points:

1. **Bottom tray overflow** — Seven panels (lap timer, DTCs, firmware, alerts, sessions, strategy, checklists) fight for horizontal space in a scrolling footer row. On tablets, most are off-screen.
2. **SettingsPanel is a junk drawer** — 1225 lines, 7 tabs (connection, gauges, calibration, finish line, drivers, alerts, events). Unrelated concerns like alert rule editing and event CRUD live inside a config modal.
3. **No navigation** — Views like EventDetail, AnalysisView, and PitBoardView use full-page conditional takeovers in App.tsx (lines 133-173). No back button, no deep links, no browser history.
4. **App.tsx is a god component** — 347 lines of hook initialization (15 hooks), modal state (3 modals), and prop threading. Every panel gets its data piped from here.
5. **5000-line single CSS file** — All styles in App.css with no scoping or organization.

## Goals

- Split the dashboard into **focused views** so users see only what's relevant to their current task.
- Support **mixed desktop + tablet** usage (pit laptop + trackside tablet).
- Add **real navigation** with browser back/forward and bookmarkable URLs.
- Decompose SettingsPanel and App.tsx into manageable units.
- Preserve all existing functionality — no features removed.

## Non-Goals

- No new UI framework (no Tailwind, no component library). Stay with vanilla CSS.
- No state management library (no Redux, no Zustand). Keep hooks + context.
- No SSR or framework migration. Stay with React 19 + Vite 8.
- No backend changes in this redesign.

## Architecture

### View Structure

Replace the single Layout with **5 top-level views** behind a persistent sidebar + status bar shell:

| View | URL Hash | Content |
|------|----------|---------|
| **Live** | `#/live` (default) | Map, camera, gauges, SDR, lap timer — the real-time cockpit |
| **Race** | `#/race` | Strategy panel, pit board, alerts, DTCs — active race management |
| **Sessions** | `#/sessions` | Session list, session detail, analysis reports, session comparison |
| **Events** | `#/events` | Event list, event detail (schedule, checklists, driver plans) |
| **Settings** | `#/settings` | Connection, camera, gauges, calibration, finish line, drivers |

### Navigation Shell

```
+-------+--------------------------------------------------+
| Logo  |  StatusBar (MQTT/GPS/SDR status, active event)   |
+-------+--------------------------------------------------+
|       |                                                  |
| Live  |                                                  |
| Race  |          Active View Content                     |
| Sess  |                                                  |
| Event |                                                  |
| Set   |                                                  |
|       |                                                  |
+-------+--------------------------------------------------+
```

- Sidebar: icon + label, collapsible on tablet (hamburger toggle).
- StatusBar: persists across all views. Loses the Settings gear (Settings is now a sidebar view). Keeps MQTT/GPS/SDR indicators and active event selector.
- Active view fills the remaining space.

### Routing

Hash-based routing with no external dependency:

```typescript
type Route =
  | { view: "live" }
  | { view: "race" }
  | { view: "sessions" }
  | { view: "sessions"; sessionId: number }
  | { view: "events" }
  | { view: "events"; eventId: number }
  | { view: "settings" }
  | { view: "settings"; tab: string }
  | { view: "pitboard" };
```

A `useRouter()` hook parses `window.location.hash`, provides `navigate(route)`, and listens for `hashchange`.

### View Decomposition

**Live View** — Map, Camera, Gauges, SDR, Lap timer. Closest to the current layout but without the 7-panel bottom tray.

**Race View** — Strategy panel (prominent), Alert panel, DTC panel, Firmware status, Alert rule editor (from Settings), "Open Pit Board" button.

**Sessions View** — Session list with CRUD, inline session detail, inline analysis tabs (replaces AnalysisView takeover), inline session comparison (replaces modal).

**Events View** — Event list with CRUD, inline EventDetail (replaces takeover), checklist run workflow (from bottom tray), direct template management access.

**Settings View** — Pure configuration: Connection, Camera, SDR, Gauges, Calibration, Finish Line, Drivers, Import/Export. No events or alerts tabs.

### Component Architecture

```
App
├── MqttProvider
│   └── ActiveEventProvider
│       └── AppShell
│           ├── RouterProvider
│           │   └── Shell
│           │       ├── Sidebar
│           │       ├── StatusBar
│           │       └── ViewOutlet
│           │           ├── LiveView
│           │           ├── RaceView
│           │           ├── SessionsView
│           │           ├── EventsView
│           │           ├── SettingsView
│           │           └── PitBoardView
```

### Hook Reorganization

| Hook | Used by |
|------|---------|
| useTelemetry | LiveView, RaceView (shared via TelemetryProvider context) |
| useCamera | LiveView |
| useSDR | LiveView |
| useConfig | Shell (provides config), SettingsView (edits config) |
| useLapTimer | LiveView, RaceView (shared via LapTimerProvider context) |
| useFirmware | RaceView |
| useAlerts | RaceView (shared via AlertProvider context) |
| useDrivers | SessionsView, SettingsView |
| useSession | SessionsView |
| useTelemetrySampler | LiveView (runs during active session) |
| useStrategy | RaceView |
| useEvents | EventsView, StatusBar (event selector) |
| useChecklists | EventsView |
| useReport | SessionsView (analysis) |

### Shared Contexts (new)

- **TelemetryContext** — metrics, gps, trail, dtcs, connectionStatus, publish
- **LapTimerContext** — depends on GPS from TelemetryContext
- **AlertContext** — depends on metrics from TelemetryContext

### CSS Strategy

Split App.css (~5000 lines) into view-scoped files under `src/styles/`: global.css, live.css, race.css, sessions.css, events.css, settings.css, components.css.

### Tablet Responsive Behavior

- Sidebar collapses to icons only (40px) at ≤1024px
- Live View stacks map/camera vertically; gauges become horizontal scroll row
- Race View becomes single-column stack
- Settings tabs become dropdown selector on small screens

## Migration Path

7 incremental phases, each producing a working build:

1. **Phase 1: Shell + Router** — Add sidebar, router, Shell. Wrap existing Layout as LiveView.
2. **Phase 2: Extract Race View** — Move strategy, alerts, DTCs, firmware to RaceView.
3. **Phase 3: Extract Sessions View** — Move sessions, analysis, comparison to SessionsView.
4. **Phase 4: Extract Events View** — Move events and checklists to EventsView.
5. **Phase 5: Refactor Settings** — Remove events/alerts tabs, convert modal to view.
6. **Phase 6: CSS Split** — Extract styles into per-view files.
7. **Phase 7: Hook Contexts** — Promote shared hooks to context providers.

## Decisions

1. **Pit Board mode** — Becomes a route (`#/pitboard`) for deep-linking from pit crew tablets.
2. **Alert rule editing** — Moves from Settings to Race view.

## Risks

- **Hook re-initialization on view switch** → TelemetryContext at Shell level prevents MQTT reconnect
- **CSS class name collisions during migration** → CSS split runs last; App.css stays intact during earlier phases
- **Existing tests** → 9 unit test files test hooks/components in isolation; should not break
