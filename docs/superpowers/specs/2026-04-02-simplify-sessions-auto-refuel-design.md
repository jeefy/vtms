# Simplify Sessions & Auto-Detect Refuelling

**Date:** 2026-04-02
**Status:** Approved

## Problem

The current session/stint/pit-stop workflow requires too much manual effort from a small race team. Driver stints, pit stop logging, and driver plan scheduling add overhead without enough value during a 24 Hours of Lemons race. Fuel refuelling is currently logged manually but the fuel gauge hardware already provides real-time data that can detect refuels automatically.

## Design

### Concept

Replace the multi-layered session/stint/pit-stop model with two simple concepts:

1. **Race Day** — a session with a manual start and end. One button to start, one to stop.
2. **Refuel Event** — automatically detected when the fuel gauge reports a significant level increase.

### Database Changes

**Rename `pit_stops` to `refuel_events` with simplified schema:**

```sql
CREATE TABLE IF NOT EXISTS refuel_events (
  id SERIAL PRIMARY KEY,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  detected_at TIMESTAMPTZ NOT NULL,
  fuel_start REAL NOT NULL,  -- % at detection start (the min before the jump)
  fuel_end REAL NOT NULL,    -- % at detection end (the peak after the jump)
  created_at TIMESTAMPTZ DEFAULT NOW()
);
```

**Drop tables:**
- `stints`
- `driver_plans`

**Keep unchanged:**
- `sessions` — already has `started_at`/`ended_at`, which is all we need
- `events`, `schedule_blocks`, `drivers`, `laps`, `setup_entries`, `telemetry`

### Ingest: FuelWatcher

New module in `ingest/` — a `FuelWatcher` class that detects refuelling events.

**Behavior:**
- Subscribes to the fuel level MQTT topic (`lemons/fuel/fuel_level` or configured equivalent)
- Maintains a rolling window of `(timestamp, fuel_percent)` readings, trimmed to the last 5 minutes
- On each new reading, checks: `current_level - min(window) >= REFUEL_THRESHOLD`
- Default threshold: 30% (configurable via `REFUEL_THRESHOLD_PCT` env var)
- Default window: 5 minutes (configurable via `REFUEL_WINDOW_SECS` env var)

**When a refuel is detected:**
1. Query the DB for the active session (`started_at IS NOT NULL AND ended_at IS NULL`)
2. If an active session exists, insert a `refuel_events` row with:
   - `session_id` = active session ID
   - `detected_at` = timestamp of the reading that triggered detection
   - `fuel_start` = the minimum fuel level in the window
   - `fuel_end` = the current fuel level
3. Enter a 5-minute cooldown to avoid duplicate detections from the same refuel
4. If no active session, silently ignore

**Expected refuel signature:** Fuel rises from ~20% to ~90%+ within ~4 minutes.

### Server API Changes

**Remove:**
- `GET/POST /sessions/:id/stints` (strategy-api.ts)
- `GET/POST/PUT /sessions/:id/pitstops` (strategy-api.ts)
- Driver plan endpoints from event-api.ts
- Associated TypeScript types (stint types, pit stop types)

**Keep:**
- All session CRUD endpoints — already suited for race day start/end
  - `POST /sessions` creates a race day (sets `started_at = now`)
  - `PUT /sessions/:id` with `ended_at = now` ends it
- `GET /sessions/trends` and `GET /sessions/:id/compare/:otherId`

**Add:**
- `GET /sessions/:id/refuels` — returns refuel events for a session, ordered by `detected_at`

### Strategy Engine Changes (web)

**Keep:**
- `computeFuelConsumptionRate()` — still useful for live fuel estimate
- `computeLapsRemaining()` — still useful for pit board display

**Remove:**
- `simulatePitWindows()` — no longer needed without stint planning
- `analyzePitWindow()` — no longer needed
- Related types: `SimulationInput`, `SimResult`, `PitWindowAnalysis`

### Frontend Changes

**Remove:**
- Stint management UI (create/edit stint forms)
- Pit stop logging UI (manual pit stop entry)
- Driver plan/schedule assignment UI
- Pit window simulation display

**Simplify PitBoardView:**
- Keep: fuel level gauge, consumption rate, laps remaining, fuel danger alert (< 3 laps)
- Add: refuel event history list (time, fuel start % → end %)

**Simplify SessionsView:**
- "Start Race Day" / "End Race Day" buttons
- List of past race days (date, duration)
- Remove stint/driver columns

**Simplify useStrategy hook:**
- Keep fuel level tracking from MQTT
- Remove stint-related state
- Remove `setManualFuel()` — refuels are auto-detected server-side

### Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `REFUEL_THRESHOLD_PCT` | `30` | Minimum fuel level increase (%) to trigger refuel detection |
| `REFUEL_WINDOW_SECS` | `300` | Rolling window duration (seconds) for detection |
| `FUEL_MQTT_TOPIC` | `lemons/fuel/fuel_level` | MQTT topic for fuel level readings |
| `REFUEL_COOLDOWN_SECS` | `300` | Cooldown after detection before another can trigger |

## Out of Scope

- Lap timing changes (unchanged)
- Fuel gauge ESP32 firmware (unchanged — it already publishes what we need)
- Event/schedule block management (unchanged, just driver plans removed)
- GPS/OBD-II client changes (unchanged)
