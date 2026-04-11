# Dashboard Cleanup Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Fix the active-event dropdown bug, move event management into the Settings modal, and cap transcription log height.

**Architecture:** Three independent changes: (1) Simplify ActiveEventContext to use id-only state, eliminating the useEffect that causes the dropdown reset bug. (2) Add an Events tab to SettingsPanel with full CRUD, removing the dashboard EventListPanel. (3) Cap `.transcription-log` to max-height: 120px.

**Tech Stack:** React, TypeScript, CSS

---

### Task 1: Fix ActiveEventContext (id-based)

**Files:**
- Modify: `web/src/contexts/ActiveEventContext.tsx` (full rewrite)

Rewrite to store `activeEventId: number | null` instead of `Event | null`. Remove the `events` prop and the `useEffect` that watches it (the bug source). Initialize from localStorage on mount only.

### Task 2: Update App.tsx + StatusBar for id-based active event

**Files:**
- Modify: `web/src/App.tsx`
- Modify: `web/src/components/StatusBar.tsx`

- `ActiveEventProvider` no longer needs `events` prop
- `useActiveEvent()` now returns `{ activeEventId, setActiveEventId }`
- StatusBar handler simplifies: `onSetActiveEvent` just calls `setActiveEventId(id)`
- Remove the event-object lookup in the handler

### Task 3: Update ChecklistsPanel for id-based active event

**Files:**
- Modify: `web/src/components/ChecklistsPanel.tsx`

- Use `activeEventId` instead of `activeEvent?.id`
- The header that shows `activeEvent.name` needs the event name — pass events list or look up by id
- Guard on `!activeEventId` instead of `!activeEvent`

### Task 4: Add Events tab to SettingsPanel

**Files:**
- Modify: `web/src/components/SettingsPanel.tsx`
- Modify: `web/src/App.tsx` (pass events props to SettingsPanel)

- Add `events` tab to the activeTab union type
- Add "Events" tab button
- Render event list with create/delete actions
- Click event opens EventDetail (via callback prop)
- Pass `eventsHook` + event handlers as new props to SettingsPanel

### Task 5: Remove EventListPanel from dashboard

**Files:**
- Modify: `web/src/App.tsx` (remove eventListOpen state, hamburger handler, events Layout slot)
- Modify: `web/src/components/StatusBar.tsx` (remove onEvents prop and hamburger button)
- Modify: `web/src/components/Layout.tsx` (remove events slot)

### Task 6: Cap transcription log height

**Files:**
- Modify: `web/src/App.css`

- `.transcription-log-container`: remove `flex: 1`, add `flex: 0 0 auto`
- `.transcription-log`: add `max-height: 120px`

### Task 7: Full build verification

Run `npx tsc --noEmit` in both server/ and web/, plus `npx vite build` in web/.

### Task 8: Commit and deploy

Commit all changes and push to trigger CI/CD.
