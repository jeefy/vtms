# SO-19 UI Spec: Race Schedule Discoverability

## Goal

Improve schedule editing discoverability by surfacing schedule context in Race and Events views, and by adding a one-click path into the Event schedule editor.

## Changes Implemented

### 1) Race view quick access

- Added a collapsible `Race Schedule` section in `web/src/views/RaceView.tsx`.
- Section loads schedule data for the active event and displays **today's** schedule blocks (based on event `start_date` + `day_offset`).
- Included an `Edit Schedule` button that deep-links directly to the event schedule tab via:
  - `#/events/{activeEventId}/schedule`
- Empty/error/loading states are shown when no active event exists, schedule data is loading, or fetch fails.

### 2) Events view schedule visibility

- Updated `web/src/views/EventsView.tsx` so the active event card now shows:
  - A `View Schedule` badge
  - A short same-day schedule preview (up to two blocks plus overflow count)
- `View Schedule` deep-links to the schedule tab for that event.

### 3) Status bar schedule hint

- Added an optional schedule indicator in `web/src/components/StatusBar.tsx`.
- Indicator shows the current/next block label and time for the active event.
- Plumbed this hint from `web/src/App.tsx` where active event schedule detail is fetched and interpreted.

### 4) Router support for schedule tab deep-linking

- Extended `web/src/hooks/useRouter.ts` to parse and generate:
  - `#/events/{eventId}/{tab}` where `{tab}` is one of `schedule | checklist | sessions`
- Updated `web/src/components/events/EventDetail.tsx` to auto-select the tab when routed with an explicit tab segment.

## UX Notes

- Existing schedule editing behavior in `EventDetail > Schedule` remains intact.
- Users can now reach the schedule editor from Race view in one click.
- Users get schedule wayfinding in both Events cards and status bar context.
