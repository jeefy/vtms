# SO-18 UI wiring note

## Scope

Wire the existing `ChecklistsPanel` into the main sidebar as a first-class `Checklists` view without changing checklist behavior.

## Implemented UI changes

- Added `checklists` as a top-level route/view in `web/src/hooks/useRouter.ts`.
- Added hash routing support for `#/checklists` in both parse and serialize logic.
- Added `Checklists` sidebar entry in `web/src/components/Sidebar.tsx` between `Events` and `Settings`.
- Added a dedicated checklist icon for the new sidebar nav item.
- Created `web/src/views/ChecklistsView.tsx`.
- Wired `ChecklistsView` into `web/src/components/Shell.tsx` route rendering.

## Data flow

- `Shell` passes `eventsHook` into `ChecklistsView`.
- `ChecklistsView` passes `eventsHook.events` into `ChecklistsPanel` as `events`.
- `ChecklistsPanel` continues to source active event selection from `ActiveEventContext` and checklist state/actions from `useChecklists(activeEventId)`.

## Regression risk

- Existing event-detail checklist functionality is unchanged.
- `ChecklistsPanel` code path is reused directly (no duplicated checklist logic).
- Shared checklist styles remain sourced from `web/src/styles/events.css`.

## Validation

- `make web-test` passed.
- `make ci` passed.
