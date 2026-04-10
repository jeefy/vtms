# SO-35: Checklists top-level navigation and route integration

## Scope
Expose `ChecklistsPanel` as a first-class top-level destination so users can reach checklist workflows directly from primary navigation.

## Current routing and navigation audit
- `web/src/hooks/useRouter.ts` already includes `Route` support for `{ view: "checklists" }` and hash parsing/serialization for `#/checklists`.
- `web/src/components/Sidebar.tsx` already contains a top-level `Checklists` nav item between `Events` and `Settings`.
- `web/src/components/Shell.tsx` already routes `route.view === "checklists"` to `ChecklistsView`.
- `web/src/views/ChecklistsView.tsx` already renders the integrated `ChecklistsPanel` with event data (`eventsHook.events`).

## Implementation completed for SO-35
- Added coverage to lock in route behavior:
  - `web/src/__tests__/useRouter.test.ts`
  - parse assertion for `#/checklists`
  - hash serialization assertion for `{ view: "checklists" }`
  - round-trip coverage including `{ view: "checklists" }`
- Added sidebar behavior coverage:
  - `web/src/__tests__/Sidebar.test.tsx`
  - verifies Checklists is rendered as a top-level nav entry
  - verifies active-state styling when route is `checklists`
  - verifies clicking the entry navigates to `{ view: "checklists" }`

## QA handoff notes
- Manual flow:
  1. Open the app and confirm the left navigation includes `Checklists`.
  2. Click `Checklists`; confirm URL hash becomes `#/checklists` and checklist UI loads.
  3. Confirm `Checklists` shows active nav styling.
  4. Switch between other top-level views (Live/Race/Sessions/Events/Settings) and confirm active state follows current view without regressions.
- Checklist usage behavior remains unchanged: an active event must still be selected in the status bar to run checklist actions.

## Validation
- Ran `make web-test` from repo root.
- Result: pass (all web unit tests green).
