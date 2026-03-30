# Checklist Refactor: Top-Level Panel + Active Event Selector

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Move checklists from buried-in-EventDetail to a top-level panel with an active-event selector, so trackside checklist use is fast and frictionless.

**Architecture:** Add a `checklist_runs` table to group template instantiations. Add an ActiveEvent React context backed by localStorage. Create a new top-level ChecklistsPanel that reads templates, starts runs, tracks progress, and supports sign-off. Wire it into Layout as a bottom panel.

**Tech Stack:** React 18, TypeScript, Express, PostgreSQL, CSS (existing `App.css`)

---

### Task 1: Database Migration — `checklist_runs` Table + `run_id` Column

**Files:**
- Modify: `server/src/migrate.ts:149-182`

**Step 1: Add new table and alter existing table in MIGRATIONS string**

Add before the closing backtick of the MIGRATIONS string, after the `event_checklist_items` table:

```sql
CREATE TABLE IF NOT EXISTS checklist_runs (
  id BIGSERIAL PRIMARY KEY,
  event_id BIGINT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  template_id BIGINT REFERENCES checklist_templates(id) ON DELETE SET NULL,
  template_name VARCHAR(255) NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  signed_off_by VARCHAR(255),
  signed_off_at TIMESTAMPTZ,
  status VARCHAR(20) NOT NULL DEFAULT 'in_progress'
);

ALTER TABLE event_checklist_items ADD COLUMN IF NOT EXISTS run_id BIGINT REFERENCES checklist_runs(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_checklist_runs_event ON checklist_runs(event_id);
CREATE INDEX IF NOT EXISTS idx_event_checklist_items_run ON event_checklist_items(run_id);
```

**Step 2: Verify server builds**

Run: `cd server && npx tsc --noEmit`
Expected: No errors

**Step 3: Commit**

```
feat(db): add checklist_runs table and run_id column
```

---

### Task 2: Server API — Checklist Runs Endpoints

**Files:**
- Create: `server/src/checklist-run-api.ts`
- Modify: `server/src/event-api.ts:506-556` (update from-template to create a run)
- Modify: `server/src/index.ts` or wherever routers are mounted

**Step 1: Create `checklist-run-api.ts`**

New router mounted at `/api/events/:eventId/checklist-runs`:

```typescript
// GET /api/events/:eventId/checklist-runs — list runs for an event
// GET /api/events/:eventId/checklist-runs/:runId — get run with items
// PUT /api/events/:eventId/checklist-runs/:runId/sign-off — sign off a run
// DELETE /api/events/:eventId/checklist-runs/:runId — delete a run
```

**Step 2: Update `from-template` endpoint in event-api.ts**

Modify `POST /:id/checklist/from-template` to:
1. Create a `checklist_runs` row first (event_id, template_id, template_name from template lookup)
2. Insert items into `event_checklist_items` with the new `run_id`
3. Return the run object with its items

**Step 3: Verify server builds**

Run: `cd server && npx tsc --noEmit`

**Step 4: Commit**

```
feat(api): add checklist-run endpoints and update from-template to create runs
```

---

### Task 3: TypeScript Types — Frontend Types for Runs

**Files:**
- Modify: `web/src/types/event.ts`

**Step 1: Add new types**

```typescript
export interface ChecklistRun {
  id: number;
  event_id: number;
  template_id: number | null;
  template_name: string;
  started_at: string;
  signed_off_by: string | null;
  signed_off_at: string | null;
  status: 'in_progress' | 'completed';
}

export interface ChecklistRunDetail extends ChecklistRun {
  items: EventChecklistItem[];
}
```

Add `run_id: number | null;` to `EventChecklistItem`.

**Step 2: Commit**

```
feat(types): add ChecklistRun types and run_id to EventChecklistItem
```

---

### Task 4: Frontend Hook — `useChecklists`

**Files:**
- Create: `web/src/hooks/useChecklists.ts`

**Step 1: Create the hook**

A focused hook for the top-level panel. It needs:
- `fetchRuns(eventId)` — list runs for active event
- `startRun(eventId, templateId)` — POST from-template, returns run
- `toggleItem(eventId, itemId, checked)` — PUT checklist item
- `signOff(eventId, runId, signedOffBy)` — PUT sign-off
- `deleteRun(eventId, runId)` — DELETE run
- `fetchTemplates()` — reuse existing template list endpoint

State: `runs: ChecklistRunDetail[]`, `templates: ChecklistTemplate[]`, `loading`

Auto-refresh runs when eventId changes.

**Step 2: Verify web builds**

Run: `cd web && npx tsc --noEmit`

**Step 3: Commit**

```
feat(hooks): add useChecklists hook for top-level checklist panel
```

---

### Task 5: Active Event Context

**Files:**
- Create: `web/src/contexts/ActiveEventContext.tsx`
- Modify: `web/src/App.tsx` (wrap with provider)

**Step 1: Create context**

```typescript
// Provides { activeEvent, setActiveEvent, clearActiveEvent }
// Persists selected event ID to localStorage key "vtms-active-event-id"
// On mount, reads localStorage and matches against events list
// Exports ActiveEventProvider and useActiveEvent hook
```

**Step 2: Wrap AppContent with ActiveEventProvider**

In `App.tsx`, wrap `<AppContent />` (inside `<MqttProvider>`) with `<ActiveEventProvider events={...}>`.

Note: ActiveEventProvider needs the events list. It should accept `events: Event[]` as a prop, or fetch them internally. Simplest: accept as prop, since `useEvents()` is already called in AppContent.

**Step 3: Verify web builds**

Run: `cd web && npx tsc --noEmit`

**Step 4: Commit**

```
feat(context): add ActiveEventContext with localStorage persistence
```

---

### Task 6: StatusBar — Active Event Selector

**Files:**
- Modify: `web/src/components/StatusBar.tsx`

**Step 1: Add active event dropdown**

Add to StatusBar props:
```typescript
events: Event[];
activeEventId: number | null;
onSetActiveEvent: (id: number | null) => void;
```

In the `status-bar-center` div (currently just shows "VTMS Live"), add a dropdown:
- If no events, show "VTMS Live"
- If events exist, show a `<select>` with event names, prefixed with "VTMS Live — "
- Selected value is `activeEventId`
- onChange calls `onSetActiveEvent`
- Include a "No Event" option

**Step 2: Update App.tsx to pass the new props**

Wire `useActiveEvent()` and `eventsHook.events` into StatusBar.

**Step 3: Verify web builds**

Run: `cd web && npx tsc --noEmit`

**Step 4: Commit**

```
feat(ui): add active event selector to StatusBar
```

---

### Task 7: ChecklistsPanel Component

**Files:**
- Create: `web/src/components/ChecklistsPanel.tsx`

**Step 1: Build the panel**

Three sections:

1. **No active event state**: "Select an active event in the status bar to use checklists"

2. **Template picker**: Grid of template cards with "Start" button. Clicking starts a run.

3. **Active runs**: For each in-progress run, show:
   - Template name + progress bar (X/Y items, Z%)
   - Checkboxes for each item, grouped by category
   - "Sign Off" button (prompts for initials/name)

4. **Completed runs**: Collapsed list of signed-off runs showing template name, signed off by, and timestamp.

Uses `useChecklists` hook + `useActiveEvent` context.

**Step 2: Verify web builds**

Run: `cd web && npx tsc --noEmit`

**Step 3: Commit**

```
feat(ui): add top-level ChecklistsPanel component
```

---

### Task 8: Layout Integration

**Files:**
- Modify: `web/src/components/Layout.tsx` (add `checklists` slot)
- Modify: `web/src/App.tsx` (render ChecklistsPanel)

**Step 1: Add checklists to Layout**

Add `checklists?: ReactNode` to LayoutProps. Render it in the bottom panels section.

**Step 2: Wire ChecklistsPanel in App.tsx**

Import and render `<ChecklistsPanel />` in the `checklists` Layout slot. It should always render (the panel itself handles the "no active event" state).

**Step 3: Verify web builds**

Run: `cd web && npx tsc --noEmit`

**Step 4: Commit**

```
feat(ui): wire ChecklistsPanel into Layout as bottom panel
```

---

### Task 9: CSS Styling

**Files:**
- Modify: `web/src/App.css`

**Step 1: Add checklist panel styles**

Style the new `.checklists-panel`, template cards, run progress bars, sign-off UI. Follow existing patterns from `.checklist-panel` styles already in App.css.

Key classes:
- `.checklists-panel` — container
- `.checklists-no-event` — placeholder message
- `.checklists-template-grid` — template card layout
- `.checklists-template-card` — individual template
- `.checklists-run` — active run container
- `.checklists-run-header` — run name + progress
- `.checklists-run-signoff` — sign-off button/form
- `.checklists-completed` — completed runs section

**Step 2: Style active event selector in StatusBar**

Style the dropdown to fit the status bar aesthetic.

**Step 3: Commit**

```
style: add ChecklistsPanel and active event selector styles
```

---

### Task 10: Simplify EventDetail Checklist Tab

**Files:**
- Modify: `web/src/components/events/EventDetail.tsx`

**Step 1: Replace interactive checklist with read-only summary**

In the checklist tab, instead of the full `ChecklistPanel` with add/edit/delete, show:
- A read-only list of checklist runs for this event
- Each run shows: template name, status, signed-off-by, timestamp
- Items listed as read-only (no checkboxes, no add/delete)
- Link/button: "Open in Checklists Panel" that sets active event + closes EventDetail

**Step 2: Remove unused imports**

Remove `ChecklistPanel` import if no longer used in EventDetail.

**Step 3: Verify web builds**

Run: `cd web && npx tsc --noEmit`

**Step 4: Commit**

```
refactor(ui): simplify EventDetail checklist tab to read-only summary
```

---

### Task 11: Full Build + Manual Test

**Step 1: Build server**

Run: `cd server && npx tsc --noEmit`

**Step 2: Build web**

Run: `cd web && npx tsc --noEmit`

**Step 3: Verify app loads**

Run dev server and verify:
- StatusBar shows active event selector
- Bottom panels show Checklists panel
- Can select active event
- Can start a checklist run from template
- Can check items off
- Can sign off
- EventDetail checklist tab shows read-only summary

**Step 4: Final commit if any fixups needed**

---

## Design Decisions

- **Open Q1 (Sign-off):** Prompt for name/initials when signing off. Store in `signed_off_by`.
- **Open Q2 (Multiple runs):** Yes, `checklist_runs` table handles this — each "Start" creates a new run row.
- **Open Q3 (Template management):** Accessible via "Manage Templates" button in the ChecklistsPanel (reuses existing `ChecklistTemplateManager` modal).
