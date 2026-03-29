# Performance Analysis Suite — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a full-page post-session analysis dashboard with telemetry sampling, uPlot charts, canvas track maps, auto-detected sectors, and cross-session trends.

**Architecture:** Client-side telemetry sampling (1 Hz) buffered and batch-POSTed to PostgreSQL. Server aggregates into report payloads. Frontend renders via uPlot charts and canvas track maps with tab-based navigation.

**Tech Stack:** React 19, uPlot, HTML5 Canvas, Express 5, PostgreSQL, TypeScript

---

### Task 1: Database Migration — session_samples and sectors tables

**Files:**
- Modify: `server/src/migrate.ts:3-48`

**Step 1: Add new tables to migration string**

Add after the existing `CREATE INDEX` statements in the `MIGRATIONS` constant:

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

**Step 2: Verify build**

Run: `cd server && npx tsc --noEmit`
Expected: No errors

---

### Task 2: Install uPlot dependency

**Files:**
- Modify: `web/package.json`

**Step 1: Install uPlot**

Run: `cd web && npm install uplot`

**Step 2: Verify installation**

Run: `cd web && npx tsc --noEmit`
Expected: No errors (uPlot ships types)

---

### Task 3: Server API — Samples endpoints

**Files:**
- Create: `server/src/samples-api.ts`
- Modify: `server/src/index.ts:92`

**Step 1: Create samples router**

Create `server/src/samples-api.ts` with:

- `POST /` — batch insert samples. Body: `{ samples: [{ lapId?, timestampMs, channel, value }] }`. Insert via single multi-row INSERT for performance. Validate session exists. Return `{ inserted: number }`.
- `GET /` — query samples. Query params: `channels` (comma-separated), `lapId` (optional). Return `{ samples: [{ timestamp_ms, channel, value, lap_id }] }` ordered by timestamp_ms.

**Step 2: Mount router in index.ts**

Add import and mount: `app.use("/api/sessions/:id/samples", samplesRouter)` — note: use Express `mergeParams` in the router so `:id` is accessible.

**Step 3: Verify build**

Run: `cd server && npx tsc --noEmit`

---

### Task 4: Server API — Report endpoint

**Files:**
- Create: `server/src/report-api.ts`
- Modify: `server/src/index.ts`

**Step 1: Create report router**

Create `server/src/report-api.ts` with `GET /:id/report`:

1. Fetch session + laps
2. Fetch distinct channels from session_samples
3. Fetch all samples for this session, grouped by channel
4. Fetch sectors if they exist
5. Compute stats (best, avg, median, stddev — reuse pattern from session-api.ts)
6. Return structured payload:
   ```typescript
   {
     session: { id, label, date, driver },
     laps: PersistedLap[],
     channels: string[],
     samples: Record<string, { timestamps: number[], values: number[] }>,
     sectors: Record<number, { sector_num, start_ms, end_ms, duration_ms }[]>, // keyed by lap_id
     stats: { lapCount, bestMs, avgMs, medianMs, stddevMs }
   }
   ```

**Step 2: Mount in index.ts**

**Step 3: Verify build**

---

### Task 5: Server API — Sector computation endpoint

**Files:**
- Create: `server/src/sector-api.ts`
- Modify: `server/src/index.ts`

**Step 1: Create sector computation**

`POST /api/sessions/:id/sectors` — computes sectors from GPS traces:

1. Load all laps with GPS traces for this session
2. Find the best lap (shortest duration with GPS data)
3. Run heading-change analysis on best lap trace:
   - Compute bearing between consecutive GPS points
   - Smooth with 5-point moving average
   - Find peaks in absolute heading change rate
   - Cluster peaks within 50m of each other
   - Pick top N-1 gaps between clusters as sector boundaries (N = clamp(clusters/2, 3, 6))
4. Map sector boundaries (by fractional distance along trace) to all laps
5. INSERT sectors for each lap
6. Return computed sectors

`GET /api/sessions/:id/sectors` — retrieve stored sectors.

**Step 2: Mount and verify build**

---

### Task 6: Server API — Trends endpoint

**Files:**
- Modify: `server/src/session-api.ts`

**Step 1: Add trends endpoint**

`GET /api/sessions/trends?driverId=&limit=20`:

```sql
SELECT s.id, s.label, s.session_date, d.name as driver_name,
       MIN(l.duration_ms) as best_ms,
       AVG(l.duration_ms)::integer as avg_ms,
       COUNT(l.id)::integer as lap_count,
       STDDEV(l.duration_ms)::integer as stddev_ms
FROM sessions s
LEFT JOIN drivers d ON s.driver_id = d.id
LEFT JOIN laps l ON l.session_id = s.id AND l.lap_number > 1
WHERE ($1::bigint IS NULL OR s.driver_id = $1)
GROUP BY s.id, s.label, s.session_date, d.name
HAVING COUNT(l.id) > 0
ORDER BY s.session_date DESC
LIMIT $2
```

**IMPORTANT:** This must be mounted BEFORE the `/:id` route to avoid matching "trends" as an ID.

**Step 2: Verify build**

---

### Task 7: TypeScript types for analysis

**Files:**
- Create: `web/src/types/analysis.ts`

**Step 1: Define report and analysis types**

```typescript
export interface SessionReport {
  session: { id: number; label: string; session_date: string; driver_name: string | null };
  laps: PersistedLap[];
  channels: string[];
  samples: Record<string, { timestamps: number[]; values: number[] }>;
  sectors: Record<number, SectorTime[]>;
  stats: { lapCount: number; bestMs: number | null; avgMs: number | null; medianMs: number | null; stddevMs: number | null };
}

export interface SectorTime {
  sector_num: number;
  start_ms: number;
  end_ms: number;
  duration_ms: number;
}

export interface TrendEntry {
  id: number;
  label: string;
  session_date: string;
  driver_name: string | null;
  best_ms: number | null;
  avg_ms: number | null;
  lap_count: number;
  stddev_ms: number | null;
}

export interface SamplePoint {
  timestampMs: number;
  channel: string;
  value: number;
  lapId?: number | null;
}
```

---

### Task 8: useTelemetrySampler hook

**Files:**
- Create: `web/src/hooks/useTelemetrySampler.ts`

**Step 1: Implement sampling hook**

Hook signature:
```typescript
export function useTelemetrySampler(
  metrics: Map<string, TelemetryValue>,
  sessionId: number | null,
  currentLapId: number | null,
  channels: string[],
)
```

Implementation:
- `useRef` for sample buffer array
- `useEffect` with 1000ms `setInterval` for sampling tick
- Each tick: iterate channels, read from metrics map, push to buffer
- `useEffect` with 5000ms `setInterval` for flush tick
- Flush: POST buffer to `/api/sessions/${sessionId}/samples`, clear buffer
- Force flush on `sessionId` change (session end) and `currentLapId` change (lap complete)
- No-op when `sessionId` is null
- Return `{ sampleCount: number, flush: () => Promise<void> }` for UI feedback

---

### Task 9: useReport and useSectors hooks

**Files:**
- Create: `web/src/hooks/useReport.ts`

**Step 1: Implement useReport**

```typescript
export function useReport(sessionId: number | null) {
  // Fetches GET /api/sessions/:id/report
  // Returns { report, loading, error, refresh }
}
```

**Step 2: Implement useSectors**

```typescript
export function useSectors(sessionId: number | null) {
  // computeSectors(): POST /api/sessions/:id/sectors
  // Fetches GET /api/sessions/:id/sectors
  // Returns { sectors, loading, computeSectors, refresh }
}
```

---

### Task 10: AnalysisView — main container with tab navigation

**Files:**
- Create: `web/src/components/analysis/AnalysisView.tsx`

**Step 1: Build tab container**

- Props: `{ sessionId: number; onClose: () => void }`
- Uses `useReport(sessionId)` hook
- Tab state: `'summary' | 'telemetry' | 'track' | 'sectors' | 'trends'`
- Renders tab bar + active tab content component
- Loading/error states
- Close button returns to main dashboard

---

### Task 11: LapSummaryTab

**Files:**
- Create: `web/src/components/analysis/LapSummaryTab.tsx`

**Step 1: Build lap summary table**

- Props: receives report data
- Renders session stats row (best, avg, median, stddev)
- Renders lap table: #, time, delta to best, sector splits (if available)
- Highlight best lap row
- Format times as M:SS.mmm

---

### Task 12: TelemetryTab with uPlot

**Files:**
- Create: `web/src/components/analysis/TelemetryTab.tsx`
- Create: `web/src/components/analysis/ChannelSelector.tsx`
- Create: `web/src/components/analysis/LapSelector.tsx`

**Step 1: Build channel and lap selectors**

- ChannelSelector: multi-select from available channels
- LapSelector: multi-select from laps (show lap# and time)

**Step 2: Build uPlot chart wrapper**

- Takes selected channels + selected laps
- Filters samples data to selected channels/laps
- Builds uPlot data array: `[timestamps, ...series]`
- Configures uPlot options: axes, series colors, legend
- Uses `useRef` for uPlot container div
- Creates/destroys uPlot instance on data change
- Imports uPlot CSS

---

### Task 13: TrackMapTab with Canvas

**Files:**
- Create: `web/src/components/analysis/TrackMapTab.tsx`

**Step 1: Build canvas track renderer**

- Props: laps with GPS traces, sectors, selected lap IDs
- Uses `useRef<HTMLCanvasElement>` and `useEffect` for rendering
- Rendering logic:
  1. Compute bounding box of all GPS points
  2. Map lat/lng to canvas x/y with padding
  3. For each selected lap: draw polyline path
  4. Color-code segments by speed (green = slow, red = fast via HSL interpolation)
  5. Draw sector markers as circles/lines at boundary points
  6. Draw start/finish indicator
- Resize handling with ResizeObserver
- Lap selector to choose which laps to overlay

---

### Task 14: SectorTab

**Files:**
- Create: `web/src/components/analysis/SectorTab.tsx`

**Step 1: Build sector comparison view**

- Props: report with sectors
- Triggers sector computation if sectors are empty (via useSectors)
- Renders horizontal stacked bar chart (canvas or div-based):
  - One bar per lap
  - Segments colored by sector
  - Width proportional to duration
- Table below with numeric sector times
- Highlight best sector time per sector across all laps

---

### Task 15: TrendTab

**Files:**
- Create: `web/src/components/analysis/TrendTab.tsx`

**Step 1: Build trends chart**

- Fetches `GET /api/sessions/trends` on mount
- uPlot line chart: X = session date, Y = best lap time
- Secondary series: average lap time
- Scatter points with session labels on hover
- Shows consistency metric (stddev trend over time)

---

### Task 16: Wire into App.tsx and SessionPanel

**Files:**
- Modify: `web/src/App.tsx`
- Modify: `web/src/components/SessionPanel.tsx`
- Modify: `web/src/hooks/useSession.ts`

**Step 1: Add view state for analysis**

In App.tsx, add state:
```typescript
const [analysisSessionId, setAnalysisSessionId] = useState<number | null>(null);
```

When `analysisSessionId` is set, render `<AnalysisView>` instead of the main layout.

**Step 2: Add "Report" button to SessionPanel**

For ended sessions (has `ended_at`), show a "Report" button that calls a new `onViewReport(id)` prop.

**Step 3: Wire sampler into App**

Integrate `useTelemetrySampler` in AppContent, feeding it current metrics, active session ID, and current lap ID.

---

### Task 17: CSS Styling

**Files:**
- Modify: `web/src/App.css`

**Step 1: Add analysis view styles**

- Full-page overlay positioning
- Tab bar styling
- Lap summary table
- Chart containers with proper sizing
- Canvas track map responsive sizing
- Sector bars
- Close button positioning

---

### Task 18: Verify Build and Types

**Step 1: Run full TypeScript check**

Run: `cd web && npx tsc --noEmit`
Run: `cd server && npx tsc --noEmit`

**Step 2: Run web build**

Run: `cd web && npm run build`

**Step 3: Fix any type errors or build issues**

---
