# SO-20: Checklists top-level sidebar view

## Scope
Wire the existing `ChecklistsPanel` into navigation as a first-class view.

## Implementation
- Router (`web/src/hooks/useRouter.ts`): `Route` includes `{ view: "checklists" }`; hash parsing and serialization support `#/checklists`.
- Sidebar (`web/src/components/Sidebar.tsx`): added a checklist icon and a nav item placed between Events and Settings.
- View wrapper (`web/src/views/ChecklistsView.tsx`): renders page heading and `ChecklistsPanel`, passing `eventsHook.events` as `events`.
- Shell (`web/src/components/Shell.tsx`): added `checklists` case to `renderView()` to render `<ChecklistsView eventsHook={eventsHook} />`.

## Behavior
- Clicking **Checklists** navigates to `#/checklists`.
- Existing `ChecklistsPanel` templates and run actions are accessible from this top-level view.
- Checklist actions still require an active event selected in the status bar.

## Validation
- Ran `make web-test` from repository root.
- Result: 15 files, 141 tests passed.
