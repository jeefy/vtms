## SO-36 VTMS Schedule Editing Discoverability

### Goal
Make the schedule edit entry point obvious from primary schedule-related screens while keeping existing schedule editing behavior unchanged.

### Updated screens and states

1. Events view event cards (`#/events`)
   - Added a persistent `Edit Schedule` CTA on every event card.
   - CTA links directly to the existing schedule editor route: `#/events/{eventId}/schedule`.

2. Schedule editor destination (existing flow, unchanged)
   - The CTA lands in the existing `EventDetail` schedule tab.
   - Schedule block create/update/delete behavior is unchanged.

3. Race view schedule section (`#/race`)
   - Existing `Edit Race Schedule` action remains available and unchanged.

### QA validation notes

- From `#/events`, confirm each event card shows `Edit Schedule` without first selecting/opening nested tabs.
- Click `Edit Schedule` on any card and confirm the app opens that event on the schedule tab.
- Confirm existing schedule CRUD operations still work on `#/events/{eventId}/schedule`.
- From `#/race`, confirm `Edit Race Schedule` still opens event schedule management.
