# VTMS Dashboard Redesign Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Restructure the VTMS web dashboard from a single crowded screen into 5 purpose-driven views (Live, Race, Sessions, Events, Settings) with hash-based routing and a sidebar navigation shell.

**Architecture:** Hash-based router with no external dependency. Persistent sidebar + status bar shell wrapping a view outlet. Incremental migration over 7 phases — each phase produces a working build. Shared hooks promoted to context providers in the final phase.

**Tech Stack:** React 19, TypeScript, Vite 8, vanilla CSS. No new dependencies.

---

## Phase 1: Router + Shell (Foundation)

### Task 1.1: Create `useRouter` hook

**Files:**
- Create: `web/src/hooks/useRouter.ts`

**Step 1: Create the Route type and hook**

```typescript
export type Route =
  | { view: "live" }
  | { view: "race" }
  | { view: "sessions" }
  | { view: "sessions"; sessionId: number }
  | { view: "events" }
  | { view: "events"; eventId: number }
  | { view: "settings" }
  | { view: "settings"; tab: string }
  | { view: "pitboard" };

export type ViewName = Route["view"];

function parseHash(hash: string): Route {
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
        if (!isNaN(id)) return { view: "events", eventId: id };
      }
      return { view: "events" };
    case "settings":
      if (segments[1]) return { view: "settings", tab: segments[1] };
      return { view: "settings" };
    case "pitboard":
      return { view: "pitboard" };
    default:
      return { view: "live" };
  }
}

function routeToHash(route: Route): string {
  switch (route.view) {
    case "live": return "#/live";
    case "race": return "#/race";
    case "sessions":
      if ("sessionId" in route) return `#/sessions/${route.sessionId}`;
      return "#/sessions";
    case "events":
      if ("eventId" in route) return `#/events/${route.eventId}`;
      return "#/events";
    case "settings":
      if ("tab" in route) return `#/settings/${route.tab}`;
      return "#/settings";
    case "pitboard": return "#/pitboard";
  }
}
```

Hook implementation uses `useState` + `useEffect` for `hashchange` listener. Provides `route` (current parsed route) and `navigate(route)` (sets hash).

### Task 1.2: Create `RouterContext`

**Files:**
- Create: `web/src/contexts/RouterContext.tsx`

Provider wraps children, initializes `useRouter()`, exposes `route` and `navigate` via context. Also export a `useRoute()` hook for consumers.

### Task 1.3: Create Sidebar component

**Files:**
- Create: `web/src/components/Sidebar.tsx`

5 nav items: Live (&#9684;), Race (&#9873;), Sessions (&#9201;), Events (&#9776;), Settings (&#9881;). Each item is a button that calls `navigate()`. Active view is highlighted with `--accent` color. Collapsible state managed locally; collapses to icons-only at ≤1024px by default.

### Task 1.4: Create Shell component

**Files:**
- Create: `web/src/components/Shell.tsx`

Layout structure:
```
.shell { display: flex; height: 100vh; }
.shell-sidebar { flex-shrink: 0; }
.shell-content { flex: 1; display: flex; flex-direction: column; min-width: 0; }
.shell-header { flex-shrink: 0; }
.shell-view { flex: 1; min-height: 0; overflow: auto; }
```

Renders `<Sidebar />` + `<StatusBar />` + view outlet. The view outlet switches on `route.view` to render the appropriate view component.

Shell receives all hook data as props initially (cleaned up in Phase 7).

### Task 1.5: Create LiveView wrapper

**Files:**
- Create: `web/src/views/LiveView.tsx`

Wraps the existing `<Layout>` component with all its current props. This is a passthrough — no behavior change from the current dashboard. Receives all the same props that Layout currently gets from AppContent.

### Task 1.6: Create stub views

**Files:**
- Create: `web/src/views/RaceView.tsx` — renders "Race view — coming in Phase 2"
- Create: `web/src/views/SessionsView.tsx` — renders "Sessions view — coming in Phase 3"
- Create: `web/src/views/EventsView.tsx` — renders "Events view — coming in Phase 4"
- Create: `web/src/views/SettingsView.tsx` — renders "Settings view — coming in Phase 5"

Each stub is a simple `<div>` with a placeholder message and the view's class name.

### Task 1.7: Wire Shell into App.tsx

**Files:**
- Modify: `web/src/App.tsx`

Changes:
1. Import RouterProvider, Shell, and all view components
2. Remove the direct `<Layout>` render from AppContent
3. Remove the conditional full-page renders for pitBoardMode (line 157-173) — PitBoard becomes a route
4. Keep eventViewId and analysisSessionId conditionals for now (removed in Phases 3-4)
5. Wrap content in `<RouterProvider><Shell ... /></RouterProvider>`
6. Pass all hook data to Shell as props (Shell distributes to views)

### Task 1.8: Add shell/sidebar CSS

**Files:**
- Modify: `web/src/App.css` — append new styles at the end

Add styles for: `.shell`, `.shell-sidebar`, `.shell-content`, `.shell-header`, `.shell-view`, `.sidebar`, `.sidebar-nav-item`, `.sidebar-nav-item.active`, `.sidebar-collapsed`. Tablet media query at ≤1024px.

### Task 1.9: Update StatusBar

**Files:**
- Modify: `web/src/components/StatusBar.tsx`

Changes:
1. Remove `onOpenSettings` prop and the settings gear button (Settings is now a sidebar view)
2. Change `onPitBoard` to navigate to `#/pitboard` via `useRoute()` context
3. Keep MQTT/GPS/SDR indicators and active event selector unchanged

### Task 1.10: Unit test for useRouter

**Files:**
- Create: `web/src/__tests__/useRouter.test.ts`

Test cases:
- `parseHash("")` → `{ view: "live" }`
- `parseHash("#/race")` → `{ view: "race" }`
- `parseHash("#/sessions/42")` → `{ view: "sessions", sessionId: 42 }`
- `parseHash("#/events/7")` → `{ view: "events", eventId: 7 }`
- `parseHash("#/settings/gauges")` → `{ view: "settings", tab: "gauges" }`
- `routeToHash({ view: "sessions", sessionId: 42 })` → `"#/sessions/42"`
- Round-trip: `parseHash(routeToHash(route))` equals `route`

### Task 1.11: Build verification

**Run:** `npm run build && npm run test:unit && npm run lint` (from web/)
**Expected:** All pass. Zero regressions.
**Commit:** `feat(web): add hash router, sidebar navigation, and shell layout`

---

## Phase 2: Extract Race View

### Task 2.1: Build RaceView content

**Files:**
- Modify: `web/src/views/RaceView.tsx`

Layout: strategy panel (prominent center), alert panel (right side or below), DTC panel (collapsible section), firmware status (collapsible section). Add "Open Pit Board" button that calls `navigate({ view: "pitboard" })`.

Props: strategy state, alerts, DTCs, firmware, acknowledgeAlert, clearAlerts, handleClearDtcs, connectionStatus.

### Task 2.2: Extract AlertRuleEditor from SettingsPanel

**Files:**
- Create: `web/src/components/AlertRuleEditor.tsx`
- Modify: `web/src/components/SettingsPanel.tsx` (remove alerts tab JSX, ~200 lines)
- Modify: `web/src/views/RaceView.tsx` (add AlertRuleEditor section)

Extract the alert rule editing JSX from SettingsPanel (activeTab === "alerts" block, approximately lines 806-1003) into a standalone component. Wire it into RaceView under a collapsible "Alert Rules" section.

### Task 2.3: Wire PitBoard as route

**Files:**
- Modify: `web/src/components/Shell.tsx` — add pitboard case to view outlet switch
- Modify: `web/src/App.tsx` — remove `pitBoardMode` state (line 47-50) and conditional render (lines 157-173)
- Modify: `web/src/components/PitBoardView.tsx` — change `onExit` to `navigate({ view: "race" })`

### Task 2.4: Remove race panels from Layout

**Files:**
- Modify: `web/src/components/Layout.tsx` — remove strategy, alerts, dtc, firmware props and slots
- Modify: `web/src/views/LiveView.tsx` — stop passing those props to Layout
- Modify: `web/src/App.tsx` — route race-related props to RaceView instead of Layout

### Task 2.5: Build verification + commit

**Run:** `npm run build && npm run test:unit`
**Commit:** `feat(web): extract Race view with strategy, alerts, DTCs, and firmware`

---

## Phase 3: Extract Sessions View

### Task 3.1: Build SessionsView content

**Files:**
- Modify: `web/src/views/SessionsView.tsx`

Render SessionPanel inline. When a session is selected for analysis, render AnalysisView inline below the session list (not as a full-page takeover). Session comparison renders inline as well.

Props: session hook state, drivers, onCompare, analysis state.

### Task 3.2: Inline AnalysisView

**Files:**
- Modify: `web/src/views/SessionsView.tsx` — add local state for `analysisSessionId`, render AnalysisView inline
- Modify: `web/src/App.tsx` — remove `analysisSessionId` state (line 46) and conditional render (lines 144-154)

### Task 3.3: Inline SessionCompare

**Files:**
- Modify: `web/src/views/SessionsView.tsx` — manage comparison state locally, render SessionCompare inline
- Modify: `web/src/App.tsx` — remove `comparison` state and conditional render (lines 315-320)
- Modify: `web/src/App.tsx` — remove `sessionModalOpen` state, move SessionModal into SessionsView

### Task 3.4: Remove sessions from Layout

**Files:**
- Modify: `web/src/components/Layout.tsx` — remove sessions slot
- Modify: `web/src/views/LiveView.tsx` — stop passing session props

### Task 3.5: Deep link support

Modify SessionsView to check `route` for `sessionId` param. If present, auto-open analysis for that session on mount.

### Task 3.6: Build verification + commit

**Run:** `npm run build && npm run test:unit`
**Commit:** `feat(web): extract Sessions view with inline analysis and comparison`

---

## Phase 4: Extract Events View

### Task 4.1: Build EventsView content

**Files:**
- Modify: `web/src/views/EventsView.tsx`

Render event list (create/delete), and when an event is clicked, render EventDetail inline. The EventDetail component already exists and has tabs (schedule, checklist, sessions).

Props: events hook, drivers, sessions.

### Task 4.2: Move checklists to Events view

**Files:**
- Modify: `web/src/views/EventsView.tsx` — add ChecklistsPanel as a primary section (visible when an active event is selected)
- Modify: `web/src/components/Layout.tsx` — remove checklists slot
- Modify: `web/src/views/LiveView.tsx` — stop passing checklist props

### Task 4.3: Remove event takeover from App.tsx

**Files:**
- Modify: `web/src/App.tsx` — remove `eventViewId` state (line 51) and conditional render (lines 134-141)

### Task 4.4: Deep link support

Modify EventsView to check `route` for `eventId` param. If present, auto-open EventDetail on mount.

### Task 4.5: Build verification + commit

**Run:** `npm run build && npm run test:unit`
**Commit:** `feat(web): extract Events view with inline event detail and checklists`

---

## Phase 5: Refactor Settings

### Task 5.1: Build SettingsView

**Files:**
- Modify: `web/src/views/SettingsView.tsx`

Full-page view (not a modal). Tabs: Connection, Camera, SDR, Gauges, Calibration, Finish Line, Drivers, Import/Export. Reuse SettingsPanel form JSX but without the modal overlay wrapper.

Props: config, saveConfig, resetToDefaults, drivers, onCreateDriver, onDeleteDriver.

### Task 5.2: Remove events tab from SettingsPanel

**Files:**
- Modify: `web/src/components/SettingsPanel.tsx` (or the new SettingsView)

Remove the `"events"` option from activeTab union. Remove event-related props. Remove the events tab content block (approximately line 1004+).

### Task 5.3: Remove alerts tab from SettingsPanel

Already extracted in Task 2.2. Remove the `"alerts"` option from activeTab union if not already done.

### Task 5.4: Remove SettingsPanel modal from App.tsx

**Files:**
- Modify: `web/src/App.tsx` — remove `settingsOpen` state (line 43) and `<SettingsPanel>` conditional render (lines 289-306)
- The old `web/src/components/SettingsPanel.tsx` can be deleted once all its form content is in SettingsView

### Task 5.5: Deep link support

Modify SettingsView to check `route` for `tab` param. If present, auto-select that tab on mount.

### Task 5.6: Build verification + commit

**Run:** `npm run build && npm run test:unit`
**Commit:** `feat(web): convert Settings from modal to dedicated view, remove events/alerts tabs`

---

## Phase 6: CSS Split

### Task 6.1: Create style directory and extract styles

**Files:**
- Create: `web/src/styles/global.css` — reset, variables (lines 1-33), status bar (lines 67-170), sidebar, shell layout
- Create: `web/src/styles/live.css` — layout-main, map, camera, gauges, SDR styles
- Create: `web/src/styles/race.css` — strategy-panel, alert-panel, dtc-panel, firmware-panel styles
- Create: `web/src/styles/sessions.css` — session-panel, analysis-view, session-compare styles
- Create: `web/src/styles/events.css` — event-detail, event-list, schedule, checklists styles
- Create: `web/src/styles/settings.css` — settings-overlay, settings-panel, settings-tab styles
- Create: `web/src/styles/components.css` — shared buttons, cards, modals, forms, gauges, radial-gauge

Method: Move (not copy) style blocks from App.css into the appropriate file. Use CSS comment headers in App.css as guides.

### Task 6.2: Update imports

**Files:**
- Modify: `web/src/App.tsx` — replace `import "./App.css"` with `import "./styles/global.css"` and `import "./styles/components.css"`
- Modify: `web/src/views/LiveView.tsx` — add `import "../styles/live.css"`
- Modify: `web/src/views/RaceView.tsx` — add `import "../styles/race.css"`
- Modify: `web/src/views/SessionsView.tsx` — add `import "../styles/sessions.css"`
- Modify: `web/src/views/EventsView.tsx` — add `import "../styles/events.css"`
- Modify: `web/src/views/SettingsView.tsx` — add `import "../styles/settings.css"`

### Task 6.3: Delete App.css

Once all styles are migrated and verified working, delete `web/src/App.css`.

### Task 6.4: Build verification + commit

**Run:** `npm run build && npm run test:unit`
**Commit:** `refactor(web): split App.css into per-view style files`

---

## Phase 7: Hook Contexts

### Task 7.1: Create TelemetryContext

**Files:**
- Create: `web/src/contexts/TelemetryContext.tsx`

Wraps `useTelemetry(topicPrefix, calibration)`. Provides: metrics, gps, trail, dtcs, connectionStatus, publish. Config comes from useConfig at Shell level.

### Task 7.2: Create LapTimerContext

**Files:**
- Create: `web/src/contexts/LapTimerContext.tsx`

Wraps `useLapTimer(gps, finishLine, handleLapComplete)`. Consumes GPS from TelemetryContext. Provides: all lapTimer state and actions.

### Task 7.3: Create AlertContext

**Files:**
- Create: `web/src/contexts/AlertContext.tsx`

Wraps `useAlerts(rules, metrics, publish, topicPrefix)`. Consumes metrics/publish from TelemetryContext. Provides: alerts, toasts, acknowledgeAlert, dismissToast, clearAlerts.

### Task 7.4: Move providers to Shell

**Files:**
- Modify: `web/src/components/Shell.tsx`

Wrap view outlet: `<TelemetryProvider><LapTimerProvider><AlertProvider> ... </AlertProvider></LapTimerProvider></TelemetryProvider>`.

### Task 7.5: Simplify App.tsx

**Files:**
- Modify: `web/src/App.tsx`

Remove from AppContent: useTelemetry, useCamera, useSDR, useLapTimer, useFirmware, useAlerts, useSession, useTelemetrySampler, useStrategy, useDrivers, useEvents, useChecklists. These are now either in contexts or local to views.

AppContent should shrink to: useConfig + RouterProvider + Shell. Possibly rename to just App.

### Task 7.6: Update views to consume contexts

**Files:**
- Modify: `web/src/views/LiveView.tsx` — use `useTelemetryContext()`, `useLapTimerContext()` instead of props
- Modify: `web/src/views/RaceView.tsx` — use contexts instead of props
- Modify: `web/src/components/Shell.tsx` — stop threading hook data as props

### Task 7.7: Unit tests for new contexts

**Files:**
- Create: `web/src/__tests__/TelemetryContext.test.tsx`
- Create: `web/src/__tests__/LapTimerContext.test.tsx`
- Create: `web/src/__tests__/AlertContext.test.tsx`

Test that each context provides the expected values and updates when dependencies change.

### Task 7.8: Full build + test verification

**Run:** `npm run build && npm run test:unit && npm run lint`
**Expected:** All pass.

### Task 7.9: Final commit

**Commit:** `refactor(web): promote shared hooks to context providers, simplify App.tsx`
