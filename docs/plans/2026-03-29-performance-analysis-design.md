# Performance Analysis Suite — Design Document

**Date:** 2026-03-29
**Status:** Approved

## Vision

A full-page post-session analysis dashboard that transforms raw telemetry samples, lap data, and GPS traces into actionable insights. Telemetry overlay charts, GPS-based track maps with speed heatmaps, auto-detected sector analysis, and cross-session trend tracking — the "engineer's debrief" for a 24 Hours of Lemons team that doesn't have a professional data engineer.

## User Context

- After each session ends, the driver/crew wants to quickly understand "what happened" — which laps were fast, where time was lost, how the car behaved
- Existing system stores sessions, laps, setup snapshots, and GPS traces, but has no post-session visualization
- Live telemetry from MQTT is not persisted — analysis requires a new sampling pipeline
- Target display is a tablet or laptop at the pit stand; full-page layout is appropriate

## Architecture

```
Live MQTT telemetry
        │
        ▼
 useTelemetrySampler (browser hook)
        │  samples at 1 Hz, buffers in memory
        ▼
 Batch POST /api/sessions/:id/samples
        │  flushes every 5s or on lap/session end
        ▼
 PostgreSQL: session_samples table
        │
        ▼
 GET /api/sessions/:id/report
        │  aggregates samples, laps, GPS, sectors
        ▼
 Report UI (uPlot charts + canvas track map)
```

## Data Pipeline

| Layer | Responsibility |
|-------|---------------|
| `useTelemetry` hook | Subscribes to MQTT, feeds live dashboard — unchanged |
| `useTelemetrySampler` hook (new) | Taps into live metrics, samples at 1 Hz, buffers in memory |
| Batch POST | Flushes buffer to `POST /api/sessions/:id/samples` every 5s or on lap/session end |
| Server storage | Stores samples in `session_samples` table indexed by session/lap/channel |
| Report queries | Server aggregates and returns samples via `GET /api/sessions/:id/report` |

## Data Model

### session_samples

Sampled telemetry for post-session analysis. One row per channel per timestamp.

```sql
CREATE TABLE IF NOT EXISTS session_samples (
  id BIGSERIAL PRIMARY KEY,
  session_id BIGINT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  lap_id BIGINT REFERENCES laps(id) ON DELETE SET NULL,
  timestamp_ms BIGINT NOT NULL,
  channel TEXT NOT NULL,
  value REAL NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_samples_session_channel
  ON session_samples(session_id, channel);
CREATE INDEX IF NOT EXISTS idx_samples_lap
  ON session_samples(lap_id, channel);
```

At 1 Hz sampling with ~10 channels over a 30-minute session: ~18,000 rows. Acceptable for PostgreSQL.

### sectors

Auto-detected sector splits per lap based on GPS curvature analysis.

```sql
CREATE TABLE IF NOT EXISTS sectors (
  id BIGSERIAL PRIMARY KEY,
  session_id BIGINT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  lap_id BIGINT NOT NULL REFERENCES laps(id) ON DELETE CASCADE,
  sector_num INTEGER NOT NULL,
  start_ms BIGINT NOT NULL,
  end_ms BIGINT NOT NULL,
  duration_ms INTEGER NOT NULL,
  UNIQUE(lap_id, sector_num)
);

CREATE INDEX IF NOT EXISTS idx_sectors_session ON sectors(session_id);
```

## Server API — New Endpoints

### Samples

- `POST /api/sessions/:id/samples` — batch insert samples `{ samples: [{ lapId?, timestampMs, channel, value }] }`
- `GET /api/sessions/:id/samples?channels=RPM,SPEED&lapId=5` — query samples with optional filters

### Report

- `GET /api/sessions/:id/report` — aggregated report payload:
  - `laps`: all laps with durations, deltas, sector splits
  - `channels`: list of sampled channel names
  - `samples`: per-channel time-series arrays (for uPlot)
  - `sectors`: per-lap sector times
  - `stats`: session summary (best, avg, median, stddev)

### Sectors

- `POST /api/sessions/:id/sectors` — compute and store sectors from GPS traces (server-side)
- `GET /api/sessions/:id/sectors` — retrieve stored sectors

### Trends (cross-session)

- `GET /api/sessions/trends?driverId=1&limit=20` — returns best-lap progression, consistency metrics across recent sessions

## Client-Side Sampling

### useTelemetrySampler hook

```typescript
useTelemetrySampler(
  metrics: Map<string, TelemetryValue>,
  sessionId: number | null,
  currentLapId: number | null,
  channels: string[]  // from config, e.g. ['RPM', 'SPEED', 'COOLANT_TEMP']
)
```

Behavior:
- When `sessionId` is non-null: starts sampling at 1 Hz
- Each tick: reads current values from `metrics` map for configured channels
- Buffers samples in memory (`{ timestampMs, channel, value, lapId }[]`)
- Flushes via `POST /api/sessions/:id/samples` every 5 seconds
- Force-flushes on lap completion and session end
- Pauses when sessionId is null

### Configuration

New config key `analysis.sampleChannels: string[]` — the list of telemetry channels to sample. Defaults to `['RPM', 'SPEED', 'COOLANT_TEMP', 'OIL_TEMP', 'OIL_PRESS', 'VOLTAGE', 'TPS']`.

## Report UI

### Navigation

Full-page view accessed via "View Report" button on ended sessions in SessionPanel. Uses view-state routing (not URL routing — this is a single-page dashboard app). Tab navigation within the report page:

1. **Summary** — lap table, session stats, key metrics
2. **Telemetry** — uPlot overlay chart with channel/lap selectors
3. **Track** — canvas GPS map with speed heatmap
4. **Sectors** — sector time comparison across laps
5. **Trends** — cross-session best-lap progression

### Charting: uPlot

Selected for performance with time-series data. Lightweight (~35KB min+gz). Renders to canvas.

Usage pattern:
- X-axis: time (ms since lap start) or distance
- Y-axis: one or more channels
- Multi-series overlay: compare same channel across multiple laps
- Zoom/pan via uPlot native interaction

### Track Map: Canvas

Renders GPS trace as a path on HTML5 canvas. No map tiles (offline-friendly, simpler).

Features:
- Draw GPS trace path
- Color-code by speed (gradient from min to max)
- Show sector split markers
- Overlay multiple laps (semi-transparent paths)
- Auto-scale to fit trace bounding box

### Sector Auto-Detection

Algorithm (runs server-side when sectors are requested):

1. Take GPS trace from the best lap
2. Compute heading changes between consecutive points
3. Smooth heading with a moving average (window = 5 points)
4. Find peaks in heading change rate (corners)
5. Cluster peaks that are close together (within 50m)
6. Use the N largest gaps between clusters as sector boundaries
7. N defaults to auto (3-6 sectors based on trace complexity); user can override
8. Apply same sector boundaries to all laps via timestamp interpolation

Fallback: if GPS trace is poor (< 50 points per lap), divide into equal-time sectors.

## Component Structure

### New Components

- **AnalysisView** — full-page report container with tab navigation
- **LapSummaryTab** — lap table with times, deltas, sector splits
- **TelemetryTab** — uPlot chart with channel/lap selectors
- **TrackMapTab** — canvas track map with heatmap overlay
- **SectorTab** — sector comparison bar chart
- **TrendTab** — cross-session best-lap progression chart
- **ChannelSelector** — multi-select for telemetry channels
- **LapSelector** — multi-select for laps to overlay

### New Hooks

- **useTelemetrySampler** — client-side sampling buffer and batch POST
- **useReport** — fetches and caches report data for a session
- **useSectors** — triggers sector computation, fetches results

### Modified Components

- **SessionPanel** — adds "Report" button for ended sessions
- **App.tsx** — adds view-state routing for analysis view

## Dependencies

- **uPlot** — `npm install uplot` in web package (~35KB)
- No other new dependencies

## Migration Strategy

Same idempotent pattern: `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS` added to `migrate.ts`. Runs on server startup.
