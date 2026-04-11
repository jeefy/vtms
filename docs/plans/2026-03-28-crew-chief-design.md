# Crew Chief in a Box — Design Document

**Date:** 2026-03-28
**Status:** Approved

## Vision

Transform VTMS from a telemetry monitoring tool into a "crew chief in a box" — a system that doesn't just show data, but actively helps make race-weekend decisions. The core insight: a crew chief's value isn't in reading gauges (VTMS already does that), it's in correlating setup changes with performance, alerting on trends before they become problems, and providing actionable strategy recommendations.

## Existing Infrastructure

VTMS currently provides:

- **MQTT telemetry pipeline** — OBD-II (RPM, speed, coolant temp, oil temp, throttle, engine load), GPS (lat/lng/alt/speed/track/geohash), SDR radio scanning, camera streaming, fuel/oil/EGT/spare analog channels
- **Ingest service** (Python) — subscribes to `lemons/#` topics, batch-inserts into PostgreSQL `telemetry` table with schema `(metric, value JSONB, ts, received_at)`
- **Server** (Node.js/Express) — REST API (`/api/telemetry/sessions`, `/api/telemetry/query`), config store, MQTT WebSocket proxy, OTA management
- **Web dashboard** (React/TypeScript) — configurable gauges, GPS map with trail, lap timer with finish-line detection, camera view, SDR panel, DTC panel, firmware panel
- **Existing data model** — `TelemetryValue` (raw, value, timestamp, min/max/peak per session), `GpsData`, `Lap` (number, duration, startTime, endTime, delta), configurable `CalibrationEntry` for sensor scaling

## Feature Design

### Tier 1: Core Features

#### 1. Telemetry Alert Engine

**What:** A configurable rule engine that evaluates conditions against the live MQTT telemetry stream and fires alerts.

**Why this matters:** The existing dashboard shows current values and color zones on gauges, but requires the user to actively watch. A crew chief watches for *trends* and *anomalies* — not just absolute values.

**Design:**

Alert rules are defined in the config store alongside gauges. Each rule specifies:

```typescript
interface AlertRule {
  id: string;
  name: string;                    // "Coolant Rising Fast"
  metric: string;                  // MQTT topic suffix, e.g. "COOLANT_TEMP"
  enabled: boolean;
  condition: AlertCondition;
  severity: "info" | "warning" | "critical";
  cooldownMs: number;              // minimum time between re-fires
  message?: string;                // custom alert text
}

type AlertCondition =
  | { type: "threshold"; op: "gt" | "lt" | "gte" | "lte"; value: number }
  | { type: "rate"; op: "gt" | "lt"; perSecond: number }           // rate of change
  | { type: "session_relative"; op: "gt" | "lt"; percent: number } // % above/below session avg
  | { type: "deviation"; stddevs: number };                         // std deviations from mean
```

**Architecture:**
- Alert evaluation runs in a new `useAlerts` hook in the web app, consuming the same `metrics` map from `useTelemetry`
- The hook maintains a rolling window (configurable, default 60s) of values per metric for rate-of-change and session-relative calculations
- Fired alerts are displayed as toast notifications and logged to a scrollable alert history panel
- Alerts are also published to MQTT (`lemons/alerts/<rule-id>`) so external consumers (future LED board, etc.) can react
- Default rule set ships with the config: coolant temp > 110°C (warning), > 120°C (critical), oil temp > 130°C, coolant rate > 2°C/min

**Files to create/modify:**
- New: `web/src/types/alerts.ts` — `AlertRule`, `AlertCondition`, `FiredAlert` types
- New: `web/src/hooks/useAlerts.ts` — evaluation engine with rolling window
- New: `web/src/components/AlertPanel.tsx` — alert history + toast display
- Modify: `web/src/App.tsx` — wire `useAlerts` hook, add `AlertPanel` to Layout
- Modify: `web/src/components/Layout.tsx` — add alert panel slot
- Modify: `server/src/config-store.ts` — add `alerts: AlertRule[]` to `AppConfig`
- Modify: `web/src/types/config.ts` — mirror alert config types
- Modify: `web/src/components/SettingsPanel.tsx` — alert rule editor

---

#### 2. Setup-to-Performance Linker

**What:** Log car setup changes per session and automatically correlate them with lap time and sector performance deltas.

**Why this matters:** This is the signature "crew chief in a box" feature. No consumer tool does this well. The magic isn't recording setup sheets (that's a form) — it's answering "you changed rear spring rate from 400 to 450; here's how your Sector 3 times changed."

**Design:**

Setup data is stored as a new PostgreSQL table:

```sql
CREATE TABLE setups (
  id BIGSERIAL PRIMARY KEY,
  session_date DATE NOT NULL,
  session_label VARCHAR(255),         -- "Practice 1", "Qualifying", etc.
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notes TEXT
);

CREATE TABLE setup_entries (
  id BIGSERIAL PRIMARY KEY,
  setup_id BIGINT REFERENCES setups(id) ON DELETE CASCADE,
  category VARCHAR(100) NOT NULL,     -- "suspension", "tires", "aero", "engine"
  parameter VARCHAR(255) NOT NULL,    -- "front_spring_rate", "rear_tire_pressure"
  value VARCHAR(255) NOT NULL,        -- "450" (stored as string to handle mixed types)
  unit VARCHAR(50)                    -- "lbs/in", "psi", "degrees"
);

CREATE TABLE laps (
  id BIGSERIAL PRIMARY KEY,
  session_date DATE NOT NULL,
  setup_id BIGINT REFERENCES setups(id),
  lap_number INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  start_time TIMESTAMPTZ NOT NULL,
  end_time TIMESTAMPTZ NOT NULL,
  delta_ms INTEGER,                   -- delta from session best
  gps_trace JSONB                     -- compressed array of [lat, lng, timestamp]
);
```

**Architecture:**
- New server API routes: `POST/GET /api/setups`, `GET /api/setups/:id/compare/:otherId`
- The compare endpoint joins setup_entries diffs with lap time statistics from the `laps` table for each setup's session
- New dashboard panel: "Setup" tab with a form for entering setup parameters, organized by category
- Setup templates are configurable per car — define once which parameters your car has (spring rates, tire pressures, camber, etc.)
- Lap data is persisted to the `laps` table from the web app when a session ends (or periodically), linking to the active setup
- Comparison view shows: setup diff (what changed) alongside lap time box plots, best/avg/consistency for each session

**Files to create/modify:**
- New: `server/src/setup-api.ts` — CRUD routes for setups and setup entries
- New: `server/src/lap-api.ts` — lap persistence and comparison queries
- New: `web/src/types/setup.ts` — `Setup`, `SetupEntry`, `SetupComparison` types
- New: `web/src/hooks/useSetups.ts` — fetch/save setup data
- New: `web/src/components/SetupPanel.tsx` — setup entry form + comparison view
- Modify: `server/src/index.ts` — mount new routers
- Modify: `server/src/db.ts` — add migration for new tables
- Modify: `web/src/App.tsx` — add SetupPanel to Layout
- Modify: `web/src/hooks/useLapTimer.ts` — expose lap persistence callback

---

#### 3. Performance Analysis Suite

**What:** Lap comparison with full telemetry overlay, auto-generated track maps from GPS, corner-by-corner breakdown, and cross-session historical trends.

**Why this matters:** Other tools (Harry's Lap Timer, RaceChrono) do GPS-only lap comparison well. VTMS's differentiator is overlaying ALL telemetry channels (OBD-II + GPS + analog sensors) on the same timeline, and having data in PostgreSQL for cross-session queries.

**Design:**

Track map generation:
- On first lap with GPS, compute a reference polyline from the GPS trace
- Identify corners automatically: segments where heading change rate exceeds a threshold
- Label corners (Turn 1, Turn 2, ...) and store as track metadata
- Track maps are saved per-track (keyed by geofence or user label)

Lap comparison:
- Select 2+ laps from any session(s)
- Time-aligned overlay of any telemetry channel along the lap distance (not wall-clock time)
- Distance is computed from GPS trace cumulative haversine distance
- Color-coded delta visualization: green where reference lap is faster, red where slower

Corner analysis:
- Per-corner statistics: min speed, entry speed, apex speed, exit speed, time-in-corner
- Derived from GPS speed + track corner definitions
- Tabular view showing corner-by-corner comparison between laps

**Architecture:**
- New server API routes for track management and lap analysis
- Track map and corner detection runs server-side on stored GPS traces
- Web components render using Canvas (track map overlay) and Chart.js or lightweight charting (telemetry overlays)
- Cross-session trending: query PostgreSQL for lap times grouped by session_date, plot improvement curves

**Files to create/modify:**
- New: `server/src/track-api.ts` — track map CRUD, corner detection algorithm
- New: `server/src/analysis-api.ts` — lap comparison, corner stats, trend queries
- New: `web/src/types/track.ts` — `Track`, `Corner`, `LapComparison` types
- New: `web/src/components/TrackMapView.tsx` — canvas-rendered track with overlays
- New: `web/src/components/LapComparisonPanel.tsx` — multi-lap telemetry overlay
- New: `web/src/components/CornerAnalysisPanel.tsx` — corner-by-corner table
- Modify: `web/src/hooks/useLapTimer.ts` — persist GPS traces with lap data

---

### Tier 2: High Value

#### 4. Race Strategy Calculator

**What:** Stint planning, fuel range estimation (with manual fallback), tire degradation projection from lap time trends, and pit window optimization.

**Design:**
- Input sources: OBD-II fuel data (when available), manual fuel entry, lap time trend analysis
- Outputs: estimated laps remaining on fuel, optimal pit window, projected lap time degradation curve
- Data confidence labeling: each calculation shows whether it's based on live telemetry, manual entry, or extrapolation
- Simple state machine: green (plenty of margin) → yellow (approaching pit window) → red (pit now)

**Files to create/modify:**
- New: `web/src/types/strategy.ts`
- New: `web/src/hooks/useStrategy.ts` — calculations driven by live telemetry + manual inputs
- New: `web/src/components/StrategyPanel.tsx` — stint planner with fuel/tire displays

#### 5. Pit Board Dashboard Mode

**What:** A simplified, high-contrast, large-font dashboard preset designed to be read from across pit lane.

**Design:**
- Not a new app — a dashboard mode toggle in the existing UI
- Shows only: current lap time, gap/delta, lap count, active alerts, pit window status
- High-contrast color scheme (dark background, large white/green/red text)
- Auto-scales to fill available screen size
- Configurable: user picks which 4-6 data points to display

**Files to create/modify:**
- New: `web/src/components/PitBoardMode.tsx`
- Modify: `web/src/App.tsx` — mode toggle between standard and pit board view
- Modify: `web/src/App.css` — pit board styling

---

### Tier 3: Nice-to-Have

#### 6. Session Summary Reports

Auto-generated post-session report highlighting personal bests, anomalies, degradation trends, and setup change impacts. Rendered as HTML, downloadable as PDF.

#### 7. Race Weekend Planner

Session schedule with countdowns, practice run plans, and pre-event checklists. Simple CRUD with timer logic.

#### 8. Environmental Conditions Widget

Weather API integration (OpenWeatherMap or similar) with automatic correlation to lap time performance. Dashboard widget.

---

## Implementation Priority

Build order follows dependency chain:

1. **Alert Engine** (Tier 1) — standalone, no new DB tables, immediate value
2. **Setup-to-Performance Linker** (Tier 1) — new DB tables, but self-contained
3. **Performance Analysis Suite** (Tier 1) — builds on lap persistence from #2
4. **Race Strategy Calculator** (Tier 2) — builds on alert engine patterns from #1
5. **Pit Board Mode** (Tier 2) — purely frontend, can be done anytime
6. Tier 3 features as time allows

## Connectivity Assumptions

- **Mostly connected** — track has WiFi or user brings a hotspot
- Design for brief connectivity drops (MQTT auto-reconnects), not offline-first
- All persistent data lives in PostgreSQL on base-pi (local network)
- Web dashboard connects to server on local network — no cloud dependency

## Non-Goals

- ML/AI-based anomaly detection (no training data; simple rules are more transparent)
- Competitor tracking (manual data entry burden is too high)
- Multi-car coordination (YAGNI for most users)
- Voice/speech recognition (massive complexity, out of scope)
- Physical hardware projects (LED boards, smartwatches)
