# Setup-to-Performance Linker Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add session management with setup snapshots, lap persistence with GPS traces, driver tracking, and setup-to-performance comparison.

**Architecture:** New PostgreSQL tables (drivers, sessions, setup_entries, laps) with Express CRUD routes. Web hooks manage active sessions and persist laps in real-time. Comparison endpoint computes setup diffs and lap statistics. Migration runs on server startup.

**Tech Stack:** PostgreSQL (pg), Express, React, TypeScript

---

## Phase 1: Database Migration

### Task 1.1: Create Migration Module

**Files:**
- Create: `server/src/migrate.ts`

```typescript
import { pool } from "./db.js";

const MIGRATIONS = `
CREATE TABLE IF NOT EXISTS drivers (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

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

CREATE INDEX IF NOT EXISTS idx_sessions_date ON sessions(session_date DESC);
CREATE INDEX IF NOT EXISTS idx_sessions_driver ON sessions(driver_id);
CREATE INDEX IF NOT EXISTS idx_laps_session ON laps(session_id);
CREATE INDEX IF NOT EXISTS idx_setup_entries_session ON setup_entries(session_id);
`;

export async function runMigrations(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query(MIGRATIONS);
    console.log("[migrate] Schema migrations complete");
  } finally {
    client.release();
  }
}
```

### Task 1.2: Wire Migration into Server Startup

**Files:**
- Modify: `server/src/index.ts:7-8` — add import for migrate
- Modify: `server/src/index.ts:86-87` — add migrate route and call on startup

Add import at top:
```typescript
import { runMigrations } from "./migrate.js";
```

Add route after telemetry router mount:
```typescript
app.post("/api/migrate", async (_req, res) => {
  try {
    await runMigrations();
    res.json({ status: "ok" });
  } catch (err) {
    res.status(500).json({ error: "Migration failed", detail: String(err) });
  }
});
```

Call migration on startup — wrap the `app.listen` in an async IIFE that calls `runMigrations()` first (with a try/catch that logs but doesn't crash if DB is unavailable).

**Verify:** `pnpm --filter vtms-server build`

---

## Phase 2: Server API — Drivers

### Task 2.1: Create Driver API Router

**Files:**
- Create: `server/src/driver-api.ts`

```typescript
import { Router } from "express";
import { pool } from "./db.js";

export const driverRouter = Router();

// GET / — list all drivers
driverRouter.get("/", async (_req, res) => {
  try {
    const result = await pool.query(
      "SELECT id, name, created_at FROM drivers ORDER BY name ASC"
    );
    res.json({ drivers: result.rows });
  } catch (err) {
    res.status(500).json({ error: "Failed to list drivers", detail: String(err) });
  }
});

// POST / — create driver
driverRouter.post("/", async (req, res) => {
  const { name } = req.body as { name?: string };
  if (!name || typeof name !== "string" || name.trim().length === 0) {
    res.status(400).json({ error: "Missing or empty 'name'" });
    return;
  }
  try {
    const result = await pool.query(
      "INSERT INTO drivers (name) VALUES ($1) RETURNING id, name, created_at",
      [name.trim()]
    );
    res.status(201).json(result.rows[0]);
  } catch (err: any) {
    if (err.code === "23505") {
      res.status(409).json({ error: "Driver already exists" });
      return;
    }
    res.status(500).json({ error: "Failed to create driver", detail: String(err) });
  }
});

// DELETE /:id — remove driver
driverRouter.delete("/:id", async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid driver ID" });
    return;
  }
  try {
    const result = await pool.query("DELETE FROM drivers WHERE id = $1", [id]);
    if (result.rowCount === 0) {
      res.status(404).json({ error: "Driver not found" });
      return;
    }
    res.json({ status: "deleted" });
  } catch (err) {
    res.status(500).json({ error: "Failed to delete driver", detail: String(err) });
  }
});
```

### Task 2.2: Mount Driver Router

**Files:**
- Modify: `server/src/index.ts` — import and mount driverRouter at `/api/drivers`

**Verify:** `pnpm --filter vtms-server build`

---

## Phase 3: Server API — Sessions

### Task 3.1: Create Session API Router

**Files:**
- Create: `server/src/session-api.ts`

Endpoints:
- `GET /` — list sessions with summary (driver name, lap count, best lap)
- `POST /` — create session with optional `copySetupFrom`
- `GET /:id` — full session with setup entries and laps
- `PUT /:id` — update session fields
- `DELETE /:id` — delete session (cascades)

The `POST /` with `copySetupFrom` copies setup_entries from the source session via INSERT...SELECT.

The `GET /` uses a LEFT JOIN to drivers and a subquery for lap stats:

```sql
SELECT s.id, s.label, s.session_date, s.started_at, s.ended_at, s.notes, s.created_at,
       d.id as driver_id, d.name as driver_name,
       COALESCE(l.lap_count, 0) as lap_count,
       l.best_ms
FROM sessions s
LEFT JOIN drivers d ON s.driver_id = d.id
LEFT JOIN LATERAL (
  SELECT COUNT(*) as lap_count, MIN(duration_ms) as best_ms
  FROM laps WHERE session_id = s.id
) l ON true
ORDER BY s.session_date DESC, s.created_at DESC
```

### Task 3.2: Mount Session Router

**Files:**
- Modify: `server/src/index.ts` — import and mount sessionRouter at `/api/sessions`

**Verify:** `pnpm --filter vtms-server build`

---

## Phase 4: Server API — Setup Entries

### Task 4.1: Add Setup Entry Routes to Session Router

**Files:**
- Modify: `server/src/session-api.ts` — add PUT `/:id/setup` endpoint

The bulk upsert deletes existing entries for the session and re-inserts. This is simpler than true upsert and the entry count is small (< 50 rows typically).

```typescript
// PUT /:id/setup — bulk replace setup entries
sessionRouter.put("/:id/setup", async (req, res) => {
  const sessionId = parseInt(req.params.id, 10);
  const { entries } = req.body as { entries?: Array<{
    category: string; parameter: string; value: string; unit?: string; sortOrder?: number;
  }> };
  // validate, then DELETE + INSERT in a transaction
});
```

**Verify:** `pnpm --filter vtms-server build`

---

## Phase 5: Server API — Laps

### Task 5.1: Add Lap Routes to Session Router

**Files:**
- Modify: `server/src/session-api.ts` — add POST `/:id/laps` and POST `/:id/laps/bulk`

Single lap insert:
```sql
INSERT INTO laps (session_id, lap_number, duration_ms, start_time, end_time, delta_ms, gps_trace)
VALUES ($1, $2, $3, $4, $5, $6, $7)
ON CONFLICT (session_id, lap_number) DO UPDATE SET
  duration_ms = EXCLUDED.duration_ms,
  start_time = EXCLUDED.start_time,
  end_time = EXCLUDED.end_time,
  delta_ms = EXCLUDED.delta_ms,
  gps_trace = EXCLUDED.gps_trace
RETURNING *
```

Bulk endpoint wraps multiple inserts in a transaction.

**Verify:** `pnpm --filter vtms-server build`

---

## Phase 6: Server API — Comparison

### Task 6.1: Add Comparison Endpoint

**Files:**
- Modify: `server/src/session-api.ts` — add GET `/:id/compare/:otherId`

Queries:
1. Fetch setup_entries for both sessions
2. Compute diff (entries that differ or exist in only one)
3. Fetch lap stats for both sessions (excluding first lap and > 2 stddev outliers)
4. Check driver mismatch

Stats computation in SQL:
```sql
WITH filtered AS (
  SELECT duration_ms,
         ROW_NUMBER() OVER (ORDER BY lap_number) as rn
  FROM laps WHERE session_id = $1
),
no_outlap AS (
  SELECT duration_ms FROM filtered WHERE rn > 1
),
stats AS (
  SELECT AVG(duration_ms) as avg_ms, STDDEV(duration_ms) as stddev_ms
  FROM no_outlap
),
clean AS (
  SELECT n.duration_ms FROM no_outlap n, stats s
  WHERE n.duration_ms BETWEEN s.avg_ms - 2*s.stddev_ms AND s.avg_ms + 2*s.stddev_ms
)
SELECT COUNT(*) as lap_count,
       MIN(duration_ms) as best_ms,
       AVG(duration_ms)::integer as avg_ms,
       PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY duration_ms)::integer as median_ms,
       STDDEV(duration_ms)::integer as stddev_ms
FROM clean
```

**Verify:** `pnpm --filter vtms-server build`

---

## Phase 7: Web Types

### Task 7.1: Create Session/Setup/Driver Types

**Files:**
- Create: `web/src/types/session.ts`

```typescript
export interface Driver {
  id: number;
  name: string;
  created_at: string;
}

export interface Session {
  id: number;
  label: string;
  driver_id: number | null;
  driver_name: string | null;
  session_date: string;
  started_at: string | null;
  ended_at: string | null;
  notes: string | null;
  created_at: string;
  lap_count: number;
  best_ms: number | null;
}

export interface SetupEntry {
  id?: number;
  session_id?: number;
  category: string;
  parameter: string;
  value: string;
  unit: string | null;
  sort_order: number;
}

export interface SessionDetail extends Session {
  setup_entries: SetupEntry[];
  laps: PersistedLap[];
}

export interface PersistedLap {
  id: number;
  session_id: number;
  lap_number: number;
  duration_ms: number;
  start_time: string;
  end_time: string;
  delta_ms: number | null;
  gps_trace: GpsTracePoint[] | null;
}

export interface GpsTracePoint {
  lat: number;
  lng: number;
  alt: number | null;
  speed: number | null;
  ts: number;
}

export interface SessionComparison {
  setupDiff: SetupDiffEntry[];
  statsA: LapStats;
  statsB: LapStats;
  driverMismatch: boolean;
}

export interface SetupDiffEntry {
  category: string;
  parameter: string;
  valueA: string | null;
  valueB: string | null;
  unitA: string | null;
  unitB: string | null;
}

export interface LapStats {
  sessionId: number;
  sessionLabel: string;
  driverName: string | null;
  lapCount: number;
  bestMs: number | null;
  avgMs: number | null;
  medianMs: number | null;
  stddevMs: number | null;
}
```

---

## Phase 8: Web Hooks

### Task 8.1: Create useDrivers Hook

**Files:**
- Create: `web/src/hooks/useDrivers.ts`

Simple hook: fetches drivers on mount, exposes `createDriver(name)` and `deleteDriver(id)`.

### Task 8.2: Create useSession Hook

**Files:**
- Create: `web/src/hooks/useSession.ts`

Manages:
- `sessions` list (fetched from GET /api/sessions)
- `activeSession` (the currently open session, or null)
- `createSession(label, driverId?, copySetupFrom?)`
- `endSession(id)`
- `saveSetup(sessionId, entries)`
- `fetchSessionDetail(id)` → returns SessionDetail
- `compareSession(idA, idB)` → returns SessionComparison
- `persistLap(sessionId, lap)` — called by the lap timer
- `deleteSession(id)`

### Task 8.3: Modify useLapTimer for Lap Persistence and GPS Trace

**Files:**
- Modify: `web/src/hooks/useLapTimer.ts`

Changes:
1. Add `traceRef = useRef<GpsTracePoint[]>([])` for GPS buffering
2. On every GPS update while lap in progress, push `{ lat, lng, alt, speed, ts }` to traceRef
3. On lap completion, include `gpsTrace: traceRef.current` in the Lap object, then clear buffer
4. Add `onLapComplete` callback prop so the caller (App.tsx) can POST the lap to the server
5. Update the `Lap` type in `web/src/types/lap.ts` to include optional `gpsTrace`

---

## Phase 9: Web Components

### Task 9.1: Create DriverManager Component

**Files:**
- Create: `web/src/components/DriverManager.tsx`

Simple inline list with add/remove. Text input + "Add" button, list of names with delete button.

### Task 9.2: Create SessionModal Component

**Files:**
- Create: `web/src/components/SessionModal.tsx`

Form fields: label (text input with preset buttons: Practice, Qualifying, Race, Warmup), driver (dropdown), copy setup from (dropdown of recent sessions), notes (textarea). Save/Cancel buttons.

### Task 9.3: Create SetupSheet Component

**Files:**
- Create: `web/src/components/SetupSheet.tsx`

Categorized key-value form:
- Tabs or collapsible sections per category
- Each row: parameter name, value input, unit display
- "Add Parameter" button per category
- "Changes Only" toggle when entries were copied from another session
- Highlight changed values
- Save button calls `saveSetup`

### Task 9.4: Create SessionPanel Component

**Files:**
- Create: `web/src/components/SessionPanel.tsx`

Bottom panel showing:
- Active session indicator (label, driver, lap count, elapsed time)
- "New Session" / "End Session" buttons
- List of recent sessions (clickable to view detail)
- "Compare" mode: checkbox selection of two sessions → compare button

### Task 9.5: Create SessionCompare Component

**Files:**
- Create: `web/src/components/SessionCompare.tsx`

Two tables:
1. Setup diff: category, parameter, value A, value B (with highlight on differences)
2. Lap stats: side-by-side stats for each session
Driver mismatch warning banner if applicable.

---

## Phase 10: Integration

### Task 10.1: Wire Session System into App

**Files:**
- Modify: `web/src/components/Layout.tsx` — add `sessions?: ReactNode` prop
- Modify: `web/src/App.tsx` — import hooks and components, wire session management, pass `onLapComplete` to lap timer, add SessionPanel to Layout

### Task 10.2: Add Session Panel CSS

**Files:**
- Modify: `web/src/App.css` — styles for session panel, session modal, setup sheet, driver manager, session compare

---

## Phase 11: Build & Verify

Run:
```bash
pnpm --filter web test:unit
pnpm --filter web build
pnpm --filter vtms-server build
```

All must pass.
