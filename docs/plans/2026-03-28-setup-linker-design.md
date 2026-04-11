# Setup-to-Performance Linker — Design Document

**Date:** 2026-03-28
**Status:** Approved

## Vision

Log car setup changes per session and automatically correlate them with lap time performance. The signature "crew chief in a box" feature: not just recording setup sheets, but answering "you changed rear spring rate from 400 to 450; here's how your lap times changed."

## User Context

- Setup changes are not currently tracked consistently (no paper sheets, no spreadsheets)
- Entry friction must be extremely low or the feature won't get used
- Setup changes span: tire pressures, suspension, alignment/geometry, aero, brakes, fuel/engine
- Entry happens both pre-session (quick "what changed") and post-session (clean up during debrief)
- Driver changes happen at session boundaries (pit stops), not mid-session

## Approach: Session-Scoped Setup Snapshots

Each "session" is a server-side record with a label, driver, setup snapshot, and linked laps. The setup is stored as a flat key-value snapshot. Laps are persisted as they complete, with GPS traces. Telemetry per lap is queried from the existing `telemetry` table by time range.

## Data Model

Four new PostgreSQL tables:

### drivers

Simple roster of drivers.

```sql
CREATE TABLE IF NOT EXISTS drivers (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### sessions

The unit that ties a setup to its laps and a driver.

```sql
CREATE TABLE IF NOT EXISTS sessions (
  id BIGSERIAL PRIMARY KEY,
  label VARCHAR(255) NOT NULL,
  driver_id BIGINT REFERENCES drivers(id),
  session_date DATE NOT NULL DEFAULT CURRENT_DATE,
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### setup_entries

Flat key-value setup snapshot per session.

```sql
CREATE TABLE IF NOT EXISTS setup_entries (
  id BIGSERIAL PRIMARY KEY,
  session_id BIGINT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  category VARCHAR(100) NOT NULL,
  parameter VARCHAR(255) NOT NULL,
  value VARCHAR(255) NOT NULL,
  unit VARCHAR(50),
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE(session_id, category, parameter)
);
```

### laps

Persisted lap data linked to sessions.

```sql
CREATE TABLE IF NOT EXISTS laps (
  id BIGSERIAL PRIMARY KEY,
  session_id BIGINT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  lap_number INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  start_time TIMESTAMPTZ NOT NULL,
  end_time TIMESTAMPTZ NOT NULL,
  delta_ms INTEGER,
  gps_trace JSONB,
  UNIQUE(session_id, lap_number)
);
```

Indexes: `sessions(session_date DESC)`, `sessions(driver_id)`, `laps(session_id)`, `setup_entries(session_id)`.

Telemetry per lap is not duplicated — query the existing `telemetry` table with `WHERE received_at BETWEEN lap.start_time AND lap.end_time`.

## Server API

### Drivers
- `GET /api/drivers` — list all
- `POST /api/drivers` — create `{ name }`
- `DELETE /api/drivers/:id` — remove

### Sessions
- `GET /api/sessions` — list with optional `?driver_id=` and `?date=` filters. Returns summary: session + driver name + lap count + best lap.
- `POST /api/sessions` — create `{ label, driverId?, sessionDate?, notes?, copySetupFrom? }`. If `copySetupFrom` (session ID) provided, copies setup entries.
- `GET /api/sessions/:id` — full detail: session + setup entries + laps
- `PUT /api/sessions/:id` — update label, driver, notes, ended_at
- `DELETE /api/sessions/:id` — cascades to setup_entries and laps

### Setup Entries
- `PUT /api/sessions/:id/setup` — bulk upsert `{ entries: [{ category, parameter, value, unit, sortOrder }] }`. Replaces full snapshot.

### Laps
- `POST /api/sessions/:id/laps` — persist single completed lap `{ lapNumber, durationMs, startTime, endTime, deltaMs, gpsTrace }`
- `POST /api/sessions/:id/laps/bulk` — persist multiple laps

### Comparison
- `GET /api/sessions/:id/compare/:otherId` — returns:
  - `setupDiff`: entries that differ between sessions
  - `statsA` / `statsB`: lapCount, bestMs, avgMs, medianMs, stddevMs, driverName
  - `driverMismatch`: boolean warning

## Web App Integration

### Session Lifecycle Flow

1. User taps "New Session" in SessionPanel
2. Modal: label (with presets), driver dropdown, optional "copy setup from"
3. Session created server-side; setup entries pre-populated if copying
4. User edits setup sheet before or after running
5. Lap timer persists each completed lap with GPS trace to server
6. User taps "End Session" to close

### New Components
- **SessionPanel** — active session indicator, session list, new/end buttons. Bottom panel slot.
- **SessionModal** — create/edit dialog
- **SetupSheet** — categorized key-value form with copy-forward
- **DriverManager** — add/remove drivers (in session modal or settings)
- **SessionCompare** — setup diff table + lap stats side-by-side

### New Hooks
- **useSession** — active session state, CRUD, setup save
- **useDrivers** — driver roster fetch/create/delete

### Modified Hooks
- **useLapTimer** — when active session exists, POST each completed lap. Buffer GPS samples during lap, include trace in POST. Queue failed POSTs for retry.

## Setup Sheet UX

### First session (blank slate)
- Empty categories with "Add Parameter" button
- User types parameter name, value, unit
- This defines the implicit template

### Subsequent sessions (copy-forward)
- Pre-populates all parameters from selected source session
- User only changes what differs
- Visual highlight on changed fields

### Quick-entry mode
- "Changes Only" toggle shows only modified fields
- Minimal taps: copy from last session, change 2-3 values, save

### Design decisions
- All values stored as strings (no type enforcement)
- Units are optional but carried forward
- Parameter order preserved via `sort_order`
- No separate template management screen

## Comparison Engine

### Setup diff
Shows only parameters that changed between two sessions. Parameters in one but not the other show "—". Identical parameters hidden by default (toggleable).

### Lap stats
Per-session: lap count, best, average, median, standard deviation. First lap (out-lap) excluded. Laps > 2 stddev from median excluded (traffic/off-track). Raw vs filtered count shown.

### Driver mismatch
If sessions have different drivers, prominent warning that lap time differences may reflect driver ability.

## GPS Trace Capture

- `traceRef` buffer in `useLapTimer` accumulates `{ lat, lng, alt, speed, ts }` on every GPS update
- On lap completion, snapshot buffer into lap POST, clear for next lap
- At 10 Hz GPS for 2-minute laps: ~1200 points, ~48KB JSONB per lap
- No downsampling in MVP
- Failed POSTs queued and retried on next success

## Migration Strategy

Idempotent `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS` statements. Runs automatically on server startup. Also exposed as `POST /api/migrate`.

No migration framework — same pattern as the existing ingest service schema setup.
