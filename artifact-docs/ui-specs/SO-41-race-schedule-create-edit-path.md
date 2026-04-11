## SO-41 VTMS Race Schedule Create/Edit Discoverability

### Goal
Expose obvious create and edit entry points for race schedule management from schedule/event-focused screens, without changing backend contracts or existing schedule CRUD behavior.

### Implemented UI changes

1. Race view schedule section (`#/race`)
   - Added two explicit actions in the existing schedule card:
     - `Create Schedule Block` opens the active event's schedule tab and pre-opens the add-block form.
     - `Edit Race Schedule` opens the active event's schedule tab for normal editing.

2. Events list cards (`#/events`)
   - Replaced single schedule CTA with two discoverable actions per event card:
     - `+ Add Schedule Block`
     - `Edit Schedule`
   - Both actions keep users in the relevant event context and deep-link into schedule management.

3. Event detail schedule routing and tab sync (`#/events/{eventId}/schedule[/new]`)
   - Extended hash routing to support event tab routes and schedule-create intent:
     - `#/events/{eventId}/schedule`
     - `#/events/{eventId}/schedule/new`
   - Event detail tab clicks now update URL hash so schedule/checklist/sessions are addressable.

4. Schedule builder create intent handling
   - Added `openNewBlock` prop so the schedule builder can auto-open Day 1 add-block form when navigated via the create CTA.

### Files changed

- `web/src/views/RaceView.tsx`
- `web/src/views/EventsView.tsx`
- `web/src/components/events/EventDetail.tsx`
- `web/src/components/events/ScheduleBuilder.tsx`
- `web/src/hooks/useRouter.ts`
- `web/src/__tests__/useRouter.test.ts`
- `web/src/styles/race.css`
- `web/src/styles/events.css`

### Regression and risk notes

- Existing schedule create/edit/delete APIs are unchanged.
- Existing route forms (`#/events`, `#/events/{id}`) remain valid and supported.
- Minor UX tradeoff: create intent always opens Day 1 add form initially; users can still choose another day immediately.
