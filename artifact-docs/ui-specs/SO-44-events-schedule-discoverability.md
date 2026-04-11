# SO-44: Events Schedule Discoverability Implementation Notes

Date: 2026-04-11
Owner: Frontend Engineer
Related: SO-40, SO-44

## Scope Implemented

- Restyled the Events view `Edit Schedule` affordance into a clear action button (`.events-view__schedule-btn`).
- Moved schedule editing into the event card action cluster (`.events-view__event-actions`) so it is near-primary and visually prominent.
- Preserved existing navigation path by routing through `navigate({ view: "events", eventId })`, which opens `EventDetail` with the Schedule tab active by default.
- Kept adjacent actions functional, including event card click-to-open and delete action behavior.

## Files Changed

- `web/src/views/EventsView.tsx`
  - Added `navigate` usage from route context.
  - Added prominent `Edit Schedule` button per event card.
  - Preserved event selection behavior (`setEventViewId`) and deep-link routing with `eventId`.
  - Retained delete action with `stopPropagation()` to prevent card-click side effects.

- `web/src/styles/events.css`
  - Added new action-row layout class (`.events-view__event-actions`).
  - Added CTA styling for `.events-view__schedule-btn` (larger padding, border, contrast, interaction states).
  - Added mobile adjustment for event-card action alignment at small widths.

## Deliberate Scope Tradeoffs

- Post-create auto-open schedule flow was intentionally not implemented (explicitly out of scope for this increment).
- No backend/API changes were made.
- Kept event detail behavior unchanged; Schedule remains the default active tab in `EventDetail`.
