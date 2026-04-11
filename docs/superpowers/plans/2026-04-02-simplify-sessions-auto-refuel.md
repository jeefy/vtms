# Simplify Sessions & Auto-Detect Refuelling — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace session/stint/pit-stop complexity with simple race-day start/end and automatic refuel detection from the fuel gauge ESP32.

**Architecture:** Add a `FuelWatcher` class to the ingest service that monitors the `lemons/fuel/fuel_level` MQTT topic, detects refuels via a rolling-window threshold check, and writes events to a new `refuel_events` table. Remove stints, pit stops, driver plans, and pit-window simulation from server and frontend. Keep fuel level display, consumption rate, and laps-remaining on the pit board.

**Tech Stack:** Python (ingest), TypeScript/Express (server), TypeScript/React (web), PostgreSQL

---

### Task 1: Database Migration — Add refuel_events, Drop stints/driver_plans

**Files:**
- Modify: `server/src/migrate.ts:227` (add migration version 4)

- [ ] **Step 1: Write the migration SQL**

Add a new migration entry (version 4) to the `MIGRATIONS` array in `server/src/migrate.ts`. Insert it after the version 3 entry (line 227, before the closing `];`):

```typescript
  {
    version: 4,
    description: "replace stints and pit_stops with refuel_events, drop driver_plans",
    sql: `
DROP TABLE IF EXISTS driver_plans;
DROP TABLE IF EXISTS stints;
DROP TABLE IF EXISTS pit_stops;

CREATE TABLE IF NOT EXISTS refuel_events (
  id BIGSERIAL PRIMARY KEY,
  session_id BIGINT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  detected_at TIMESTAMPTZ NOT NULL,
  fuel_start REAL NOT NULL,
  fuel_end REAL NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_refuel_events_session ON refuel_events(session_id);
`,
  },
```

- [ ] **Step 2: Verify server compiles**

Run: `cd server && pnpm tsc --noEmit`
Expected: Compilation errors (strategy-api.ts and event-api.ts reference dropped tables) — that's expected, we'll fix those next.

- [ ] **Step 3: Commit migration**

```bash
git add server/src/migrate.ts
git commit -m "feat(server): add migration v4 — refuel_events table, drop stints/pit_stops/driver_plans"
```

---

### Task 2: Replace strategy-api.ts — Refuels Endpoint Only

**Files:**
- Rewrite: `server/src/strategy-api.ts`
- Modify: `server/src/index.ts:150` (update import/mount)

- [ ] **Step 1: Rewrite strategy-api.ts**

Replace the entire contents of `server/src/strategy-api.ts` with a single refuels endpoint:

```typescript
import { Router, type Router as RouterType, type Request } from "express";
import { pool } from "./db.js";

type SessionParams = { id: string };

export function createStrategyRouter(): RouterType {
  const router = Router({ mergeParams: true });

  // GET /api/sessions/:id/refuels — list refuel events for a session
  router.get("/refuels", async (req: Request<SessionParams>, res) => {
    const sessionId = parseInt(req.params.id, 10);
    if (isNaN(sessionId)) {
      res.status(400).json({ error: "Invalid session ID" });
      return;
    }

    try {
      const result = await pool.query(
        `SELECT id, session_id, detected_at, fuel_start, fuel_end, created_at
         FROM refuel_events
         WHERE session_id = $1
         ORDER BY detected_at ASC`,
        [sessionId]
      );
      res.json({ refuels: result.rows });
    } catch (err) {
      console.error("[strategy-api] Failed to list refuels:", err);
      res.status(500).json({ error: "Failed to list refuels" });
    }
  });

  return router;
}
```

- [ ] **Step 2: Verify the import in index.ts still works**

The existing line in `server/src/index.ts:150` is:
```typescript
app.use("/api/sessions/:id", createStrategyRouter());
```
This still works — `createStrategyRouter` is still exported with the same signature. No changes needed to `index.ts`.

- [ ] **Step 3: Verify server compiles**

Run: `cd server && pnpm tsc --noEmit`
Expected: May still fail due to event-api.ts — that's Task 3.

- [ ] **Step 4: Commit**

```bash
git add server/src/strategy-api.ts
git commit -m "feat(server): replace stint/pitstop endpoints with GET /refuels"
```

---

### Task 3: Remove Driver Plans from event-api.ts

**Files:**
- Modify: `server/src/event-api.ts`

- [ ] **Step 1: Remove driver_plans query from GET /:id**

In `server/src/event-api.ts`, in the `GET /:id` handler (lines 62-138), remove the `plansResult` query from the `Promise.all` array (lines 97-103), remove the `plansByBlock` mapping logic (lines 114-121), and remove `driver_plans` from the schedule mapping (line 125).

The `Promise.all` block should become:

```typescript
    const [sessionsResult, blocksResult, checklistResult] =
      await Promise.all([
        pool.query(
          `SELECT es.*, s.label, s.session_date, d.name as driver_name
           FROM event_sessions es
           JOIN sessions s ON es.session_id = s.id
           LEFT JOIN drivers d ON s.driver_id = d.id
           WHERE es.event_id = $1
           ORDER BY es.sort_order`,
          [id]
        ),
        pool.query(
          `SELECT * FROM schedule_blocks
           WHERE event_id = $1
           ORDER BY day_offset, sort_order`,
          [id]
        ),
        pool.query(
          `SELECT * FROM event_checklist_items
           WHERE event_id = $1
           ORDER BY sort_order`,
          [id]
        ),
      ]);

    res.json({
      ...eventResult.rows[0],
      sessions: sessionsResult.rows,
      schedule: blocksResult.rows,
      checklist: checklistResult.rows,
    });
```

- [ ] **Step 2: Remove all driver plan endpoints**

Delete the entire "Driver Plans" section from `event-api.ts` (lines 336-454):
- `POST /:id/schedule/:blockId/drivers`
- `PUT /:id/schedule/:blockId/drivers/:planId`
- `DELETE /:id/schedule/:blockId/drivers/:planId`

Also remove the `PlanParams` type from line 6.

- [ ] **Step 3: Verify server compiles**

Run: `cd server && pnpm tsc --noEmit`
Expected: PASS (no more references to dropped tables)

- [ ] **Step 4: Run server tests**

Run: `cd server && pnpm test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add server/src/event-api.ts
git commit -m "refactor(server): remove driver plan endpoints from event-api"
```

---

### Task 4: Ingest FuelWatcher — Core Detection Logic

**Files:**
- Create: `ingest/src/vtms_ingest/fuel_watcher.py`
- Create: `ingest/tests/test_fuel_watcher.py`

- [ ] **Step 1: Write failing tests for FuelWatcher**

Create `ingest/tests/test_fuel_watcher.py`:

```python
"""Tests for FuelWatcher refuel detection logic."""

import time
from unittest.mock import MagicMock

import pytest

from vtms_ingest.fuel_watcher import FuelWatcher


def _make_watcher(**overrides) -> FuelWatcher:
    """Create a FuelWatcher with a mocked DB cursor and sensible test defaults."""
    defaults = {
        "threshold_pct": 30.0,
        "window_secs": 300,
        "cooldown_secs": 300,
    }
    defaults.update(overrides)
    watcher = FuelWatcher(**defaults)
    watcher._get_active_session_id = MagicMock(return_value=1)
    watcher._insert_refuel_event = MagicMock()
    return watcher


class TestRefuelDetection:
    """FuelWatcher detects refuel events from fuel level jumps."""

    def test_detects_large_increase(self):
        w = _make_watcher(window_secs=300)
        now = time.time()
        # Simulate fuel dropping to 20%, then jumping to 90%
        w.record(now - 60, 25.0)
        w.record(now - 30, 22.0)
        w.record(now, 20.0)
        w.record(now + 120, 60.0)
        w.record(now + 180, 90.0)
        # The jump from min(20) to 90 = 70% >= 30% threshold
        assert w._insert_refuel_event.called
        args = w._insert_refuel_event.call_args[0]
        assert args[0] == 1  # session_id
        assert args[1] == pytest.approx(20.0)  # fuel_start (min in window)
        assert args[2] == pytest.approx(90.0)  # fuel_end (current)

    def test_ignores_small_increase(self):
        w = _make_watcher(window_secs=300)
        now = time.time()
        w.record(now - 60, 50.0)
        w.record(now - 30, 48.0)
        w.record(now, 55.0)  # +7% from min — below 30% threshold
        assert not w._insert_refuel_event.called

    def test_ignores_decrease(self):
        w = _make_watcher(window_secs=300)
        now = time.time()
        w.record(now - 60, 80.0)
        w.record(now - 30, 70.0)
        w.record(now, 60.0)
        assert not w._insert_refuel_event.called

    def test_cooldown_prevents_duplicate(self):
        w = _make_watcher(window_secs=300, cooldown_secs=300)
        now = time.time()
        w.record(now - 60, 20.0)
        w.record(now, 90.0)  # triggers refuel
        assert w._insert_refuel_event.call_count == 1

        # Another reading during cooldown — should NOT trigger again
        w.record(now + 10, 92.0)
        assert w._insert_refuel_event.call_count == 1

    def test_second_refuel_after_cooldown(self):
        w = _make_watcher(window_secs=300, cooldown_secs=60)
        now = time.time()
        w.record(now - 60, 20.0)
        w.record(now, 90.0)  # triggers first refuel
        assert w._insert_refuel_event.call_count == 1

        # After cooldown + fuel drops + refuels again
        w.record(now + 120, 25.0)
        w.record(now + 180, 85.0)  # triggers second refuel
        assert w._insert_refuel_event.call_count == 2

    def test_no_active_session_skips(self):
        w = _make_watcher(window_secs=300)
        w._get_active_session_id = MagicMock(return_value=None)
        now = time.time()
        w.record(now - 60, 20.0)
        w.record(now, 90.0)
        assert not w._insert_refuel_event.called

    def test_window_trims_old_readings(self):
        w = _make_watcher(window_secs=60)
        now = time.time()
        # Old reading outside window
        w.record(now - 120, 10.0)
        # Current reading within window
        w.record(now - 30, 50.0)
        w.record(now, 55.0)
        # min in window is 50 (not 10), delta = 5% < 30%
        assert not w._insert_refuel_event.called
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd ingest && uv run pytest tests/test_fuel_watcher.py -v`
Expected: FAIL — `ModuleNotFoundError: No module named 'vtms_ingest.fuel_watcher'`

- [ ] **Step 3: Implement FuelWatcher**

Create `ingest/src/vtms_ingest/fuel_watcher.py`:

```python
"""FuelWatcher — detects refuelling events from MQTT fuel level data."""

import logging
import time
from collections import deque

import psycopg2

logger = logging.getLogger("vtms_ingest")


class FuelWatcher:
    """Monitors fuel level readings and detects refuelling events.

    Maintains a rolling window of (timestamp, fuel_percent) readings.
    When the current level exceeds the window minimum by >= threshold,
    a refuel event is recorded.
    """

    def __init__(
        self,
        threshold_pct: float = 30.0,
        window_secs: int = 300,
        cooldown_secs: int = 300,
    ):
        self.threshold_pct = threshold_pct
        self.window_secs = window_secs
        self.cooldown_secs = cooldown_secs
        self._readings: deque[tuple[float, float]] = deque()  # (ts, pct)
        self._last_trigger_ts: float = 0.0

    def record(self, ts: float, fuel_pct: float) -> None:
        """Record a fuel level reading and check for refuel."""
        # Trim readings outside the window
        cutoff = ts - self.window_secs
        while self._readings and self._readings[0][0] < cutoff:
            self._readings.popleft()

        self._readings.append((ts, fuel_pct))

        if len(self._readings) < 2:
            return

        # Check cooldown
        if ts - self._last_trigger_ts < self.cooldown_secs:
            return

        # Check for refuel: current - min >= threshold
        min_pct = min(pct for _, pct in self._readings)
        delta = fuel_pct - min_pct

        if delta >= self.threshold_pct:
            session_id = self._get_active_session_id()
            if session_id is not None:
                self._insert_refuel_event(session_id, min_pct, fuel_pct, ts)
                self._last_trigger_ts = ts
                logger.info(
                    "Refuel detected: %.1f%% → %.1f%% (session %d)",
                    min_pct,
                    fuel_pct,
                    session_id,
                )

    def _get_active_session_id(self) -> int | None:
        """Query DB for the active session. Override in tests."""
        raise NotImplementedError("Must be wired to a DB connection")

    def _insert_refuel_event(
        self, session_id: int, fuel_start: float, fuel_end: float, ts: float
    ) -> None:
        """Insert a refuel event into the DB. Override in tests."""
        raise NotImplementedError("Must be wired to a DB connection")
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd ingest && uv run pytest tests/test_fuel_watcher.py -v`
Expected: PASS (all 7 tests)

- [ ] **Step 5: Commit**

```bash
git add ingest/src/vtms_ingest/fuel_watcher.py ingest/tests/test_fuel_watcher.py
git commit -m "feat(ingest): add FuelWatcher with refuel detection logic and tests"
```

---

### Task 5: Integrate FuelWatcher into IngestPipeline

**Files:**
- Modify: `ingest/src/vtms_ingest/config.py` (add fuel watcher config fields)
- Modify: `ingest/src/vtms_ingest/server.py` (wire FuelWatcher into pipeline)
- Modify: `ingest/tests/test_pipeline.py` (add integration test)

- [ ] **Step 1: Add config fields**

Add these fields to the `Config` dataclass in `ingest/src/vtms_ingest/config.py`, after the `log_level` field (line 119):

```python
    # Fuel watcher settings
    fuel_topic: str = field(
        default_factory=lambda: os.environ.get("FUEL_MQTT_TOPIC", "lemons/fuel/fuel_level")
    )
    refuel_threshold_pct: float = field(
        default_factory=lambda: float(os.environ.get("REFUEL_THRESHOLD_PCT", "30"))
    )
    refuel_window_secs: int = field(
        default_factory=lambda: int(os.environ.get("REFUEL_WINDOW_SECS", "300"))
    )
    refuel_cooldown_secs: int = field(
        default_factory=lambda: int(os.environ.get("REFUEL_COOLDOWN_SECS", "300"))
    )
```

- [ ] **Step 2: Wire FuelWatcher into IngestPipeline**

In `ingest/src/vtms_ingest/server.py`, add the import at the top (after line 18):

```python
from vtms_ingest.fuel_watcher import FuelWatcher
```

In `IngestPipeline.__init__` (after line 104), add:

```python
        # Fuel watcher for refuel detection
        self.fuel_watcher = FuelWatcher(
            threshold_pct=self.cfg.refuel_threshold_pct,
            window_secs=self.cfg.refuel_window_secs,
            cooldown_secs=self.cfg.refuel_cooldown_secs,
        )
        self._fuel_topic = self.cfg.fuel_topic
```

Override the FuelWatcher's DB methods. Add these methods to `IngestPipeline` (after the `_ensure_schema` method, around line 127):

```python
    def _init_fuel_watcher(self):
        """Wire the fuel watcher's DB methods to this pipeline's connection."""
        pipeline = self

        def get_active_session_id() -> int | None:
            try:
                cur = pipeline.con.cursor()
                cur.execute(
                    "SELECT id FROM sessions WHERE started_at IS NOT NULL AND ended_at IS NULL LIMIT 1"
                )
                row = cur.fetchone()
                cur.close()
                return row[0] if row else None
            except Exception as e:
                logger.warning("Failed to query active session: %s", e)
                return None

        def insert_refuel_event(
            session_id: int, fuel_start: float, fuel_end: float, ts: float
        ) -> None:
            try:
                from datetime import datetime, timezone
                detected_at = datetime.fromtimestamp(ts, tz=timezone.utc)
                cur = pipeline.con.cursor()
                cur.execute(
                    "INSERT INTO refuel_events (session_id, detected_at, fuel_start, fuel_end) VALUES (%s, %s, %s, %s)",
                    (session_id, detected_at, fuel_start, fuel_end),
                )
                pipeline.con.commit()
                cur.close()
            except Exception as e:
                logger.error("Failed to insert refuel event: %s", e)
                try:
                    pipeline.con.rollback()
                except Exception:
                    pass

        self.fuel_watcher._get_active_session_id = get_active_session_id
        self.fuel_watcher._insert_refuel_event = insert_refuel_event
```

Call `_init_fuel_watcher()` in the `start()` method, after `self._ensure_schema()` (line 249):

```python
        self._init_fuel_watcher()
```

In `on_message` (line 231), after the `self.enqueue()` call, add fuel watcher handling:

```python
        # Feed fuel readings to the watcher
        if msg.topic == self._fuel_topic:
            try:
                fuel_pct = float(msg.payload.decode("utf-8"))
                self.fuel_watcher.record(time.time(), fuel_pct)
            except (ValueError, UnicodeDecodeError):
                pass
```

Add `import time` to the imports at the top of the file (it's not currently imported).

- [ ] **Step 3: Add pipeline integration test**

Add to `ingest/tests/test_pipeline.py`, at the bottom of the file:

```python
class TestFuelWatcherIntegration:
    """FuelWatcher is wired into the pipeline and receives fuel messages."""

    def test_fuel_message_reaches_watcher(self):
        p = _make_pipeline()
        # Verify fuel_watcher exists and has the configured topic
        assert hasattr(p, "fuel_watcher")
        assert p._fuel_topic == "lemons/fuel/fuel_level"

    def test_fuel_watcher_record_called_on_fuel_message(self):
        p = _make_pipeline()
        p.fuel_watcher.record = MagicMock()

        msg = MagicMock()
        msg.topic = "lemons/fuel/fuel_level"
        msg.payload = b"45.2"

        p.on_message(None, None, msg)

        p.fuel_watcher.record.assert_called_once()
        args = p.fuel_watcher.record.call_args[0]
        assert args[1] == pytest.approx(45.2)

    def test_non_fuel_message_does_not_trigger_watcher(self):
        p = _make_pipeline()
        p.fuel_watcher.record = MagicMock()

        msg = MagicMock()
        msg.topic = "lemons/RPM"
        msg.payload = b"3200"

        p.on_message(None, None, msg)

        p.fuel_watcher.record.assert_not_called()
```

- [ ] **Step 4: Run all ingest tests**

Run: `cd ingest && uv run pytest tests/ -v`
Expected: PASS

- [ ] **Step 5: Run ingest lint**

Run: `make ingest-lint`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add ingest/src/vtms_ingest/config.py ingest/src/vtms_ingest/server.py ingest/src/vtms_ingest/fuel_watcher.py ingest/tests/test_pipeline.py
git commit -m "feat(ingest): integrate FuelWatcher into IngestPipeline for auto refuel detection"
```

---

### Task 6: Simplify Frontend Types

**Files:**
- Modify: `web/src/types/strategy.ts`
- Modify: `web/src/types/event.ts`

- [ ] **Step 1: Simplify strategy.ts**

Replace the entire contents of `web/src/types/strategy.ts` with:

```typescript
/** Data confidence label for each calculation */
export type DataSource = "live" | "manual" | "extrapolated";

/** A single fuel reading (from live telemetry) */
export interface FuelReading {
  /** Fuel level in gallons */
  gallons: number;
  /** When this reading was taken */
  timestamp: number;
  /** Where this reading came from */
  source: DataSource;
  /** Which lap this corresponds to (null if between laps) */
  lapNumber: number | null;
}

/** Fuel state computed from readings */
export interface FuelState {
  /** Current fuel level in gallons */
  currentLevel: number;
  /** Consumption rate in gallons per lap */
  consumptionPerLap: number;
  /** Estimated laps remaining on current fuel */
  lapsRemaining: number;
  /** Source of the current level data */
  source: DataSource;
  /** All fuel readings */
  readings: FuelReading[];
}

/** Configuration for the strategy engine */
export interface StrategyConfig {
  /** MQTT topic suffix for fuel level (e.g. "FUEL_LEVEL") */
  fuelTopic: string;
  /** How many laps without a fuel update before falling back (0 = never) */
  fuelStaleLaps: number;
}

/** A refuel event detected by the server */
export interface RefuelEvent {
  id: number;
  session_id: number;
  detected_at: string;
  fuel_start: number;
  fuel_end: number;
  created_at: string;
}

/** Full strategy state exposed by useStrategy hook */
export interface StrategyState {
  /** Strategy config */
  config: StrategyConfig;
  /** Current fuel state */
  fuel: FuelState;
  /** Whether the strategy engine is active */
  active: boolean;
}
```

- [ ] **Step 2: Remove DriverPlan from event.ts**

In `web/src/types/event.ts`, remove the `DriverPlan` interface (lines 41-50) and remove `driver_plans: DriverPlan[];` from the `ScheduleBlock` interface (line 38).

- [ ] **Step 3: Commit**

```bash
git add web/src/types/strategy.ts web/src/types/event.ts
git commit -m "refactor(web): simplify strategy and event types — remove stints, pit stops, driver plans"
```

---

### Task 7: Simplify Strategy Engine

**Files:**
- Modify: `web/src/lib/strategy-engine.ts`
- Modify: `web/src/__tests__/strategyEngine.test.ts`

- [ ] **Step 1: Simplify strategy-engine.ts**

Replace the entire contents of `web/src/lib/strategy-engine.ts` with only the fuel calculation functions (keep `computeFuelConsumptionRate`, `computeLapsRemaining`, and `linearRegression`; remove `computeDegradation`, `simulatePitWindows`, `analyzePitWindow`, and all their types):

```typescript
import type { FuelReading } from "../types/strategy";

// ── Fuel Calculations ────────────────────────────────

/**
 * Compute average fuel consumption rate in gallons per lap.
 * Uses consecutive readings that have lap numbers to compute per-lap deltas.
 */
export function computeFuelConsumptionRate(readings: FuelReading[]): number {
  // Filter to readings with lap numbers and sort by lap
  const withLaps = readings
    .filter((r) => r.lapNumber !== null)
    .sort((a, b) => a.lapNumber! - b.lapNumber!);

  if (withLaps.length < 2) return 0;

  let totalConsumed = 0;
  let count = 0;
  for (let i = 1; i < withLaps.length; i++) {
    const delta = withLaps[i - 1].gallons - withLaps[i].gallons;
    if (delta > 0) {
      totalConsumed += delta;
      count++;
    }
  }

  return count > 0 ? totalConsumed / count : 0;
}

/**
 * Compute estimated laps remaining given current fuel and consumption rate.
 */
export function computeLapsRemaining(
  currentGallons: number,
  consumptionPerLap: number,
): number {
  if (currentGallons <= 0) return 0;
  if (consumptionPerLap <= 0) return Infinity;
  return Math.floor(currentGallons / consumptionPerLap);
}
```

- [ ] **Step 2: Update strategy engine tests**

Replace the entire contents of `web/src/__tests__/strategyEngine.test.ts` with only the fuel-related tests (remove degradation, simulatePitWindows, analyzePitWindow tests):

```typescript
import { describe, it, expect } from "vitest";
import {
  computeFuelConsumptionRate,
  computeLapsRemaining,
} from "../lib/strategy-engine";
import type { FuelReading } from "../types/strategy";

describe("computeFuelConsumptionRate", () => {
  it("returns gal/lap from fuel readings across laps", () => {
    const readings: FuelReading[] = [
      { gallons: 10, timestamp: 0, source: "live", lapNumber: 1 },
      { gallons: 9.5, timestamp: 60000, source: "live", lapNumber: 2 },
      { gallons: 9.0, timestamp: 120000, source: "live", lapNumber: 3 },
      { gallons: 8.5, timestamp: 180000, source: "live", lapNumber: 4 },
    ];
    expect(computeFuelConsumptionRate(readings)).toBeCloseTo(0.5, 2);
  });

  it("returns 0 with fewer than 2 readings", () => {
    const readings: FuelReading[] = [
      { gallons: 10, timestamp: 0, source: "live", lapNumber: 1 },
    ];
    expect(computeFuelConsumptionRate(readings)).toBe(0);
  });

  it("handles non-uniform consumption", () => {
    const readings: FuelReading[] = [
      { gallons: 10, timestamp: 0, source: "live", lapNumber: 1 },
      { gallons: 9.2, timestamp: 60000, source: "live", lapNumber: 2 },
      { gallons: 8.6, timestamp: 120000, source: "live", lapNumber: 3 },
    ];
    expect(computeFuelConsumptionRate(readings)).toBeCloseTo(0.7, 2);
  });

  it("ignores readings without lap numbers", () => {
    const readings: FuelReading[] = [
      { gallons: 10, timestamp: 0, source: "live", lapNumber: null },
      { gallons: 9.5, timestamp: 60000, source: "live", lapNumber: 1 },
      { gallons: 9.0, timestamp: 120000, source: "live", lapNumber: 2 },
    ];
    expect(computeFuelConsumptionRate(readings)).toBeCloseTo(0.5, 2);
  });

  it("ignores fuel increases (refueling)", () => {
    const readings: FuelReading[] = [
      { gallons: 10, timestamp: 0, source: "live", lapNumber: 1 },
      { gallons: 9.5, timestamp: 60000, source: "live", lapNumber: 2 },
      { gallons: 12, timestamp: 120000, source: "manual", lapNumber: 3 },
      { gallons: 11.5, timestamp: 180000, source: "live", lapNumber: 4 },
    ];
    expect(computeFuelConsumptionRate(readings)).toBeCloseTo(0.5, 2);
  });
});

describe("computeLapsRemaining", () => {
  it("divides current level by consumption rate", () => {
    expect(computeLapsRemaining(5.0, 0.5)).toBe(10);
  });

  it("returns Infinity when consumption is 0", () => {
    expect(computeLapsRemaining(5.0, 0)).toBe(Infinity);
  });

  it("returns 0 when fuel is 0", () => {
    expect(computeLapsRemaining(0, 0.5)).toBe(0);
  });

  it("floors the result", () => {
    expect(computeLapsRemaining(5.0, 0.7)).toBe(7);
  });
});
```

- [ ] **Step 3: Run web tests**

Run: `cd web && pnpm test -- --run`
Expected: May fail due to other files importing removed types — that's expected, we fix those next.

- [ ] **Step 4: Commit**

```bash
git add web/src/lib/strategy-engine.ts web/src/__tests__/strategyEngine.test.ts
git commit -m "refactor(web): simplify strategy engine — keep only fuel calculations"
```

---

### Task 8: Simplify useStrategy Hook

**Files:**
- Rewrite: `web/src/hooks/useStrategy.ts`

- [ ] **Step 1: Rewrite useStrategy hook**

Replace the entire contents of `web/src/hooks/useStrategy.ts` with a simplified version that only tracks live fuel level:

```typescript
import { useState, useRef, useCallback, useEffect } from "react";
import type { TelemetryValue } from "../types/telemetry";
import type { Lap } from "../types/lap";
import type {
  StrategyConfig,
  StrategyState,
  FuelState,
  FuelReading,
  DataSource,
} from "../types/strategy";
import {
  computeFuelConsumptionRate,
  computeLapsRemaining,
} from "../lib/strategy-engine";

/** Default strategy config */
const DEFAULT_CONFIG: StrategyConfig = {
  fuelTopic: "FUEL_LEVEL",
  fuelStaleLaps: 3,
};

export function useStrategy(
  metrics: Map<string, TelemetryValue>,
  laps: Lap[],
) {
  const [config, setConfig] = useState<StrategyConfig>(DEFAULT_CONFIG);
  const [active, setActive] = useState(false);
  const [fuelReadings, setFuelReadings] = useState<FuelReading[]>([]);

  const lastFuelLapRef = useRef(0);

  // ── Fuel tracking from live telemetry ──
  useEffect(() => {
    if (!active) return;
    const fuelTv = metrics.get(config.fuelTopic);
    if (!fuelTv || isNaN(fuelTv.value)) return;

    const currentLap = laps.length > 0 ? laps[laps.length - 1].number : null;
    // Only record one reading per lap to avoid noise
    if (currentLap !== null && currentLap !== lastFuelLapRef.current) {
      lastFuelLapRef.current = currentLap;
      const reading: FuelReading = {
        gallons: fuelTv.value,
        timestamp: Date.now(),
        source: "live",
        lapNumber: currentLap,
      };
      setFuelReadings((prev) => [...prev, reading]);
    }
  }, [active, metrics, laps, config.fuelTopic]);

  // ── Start/stop ──
  const start = useCallback(() => {
    setActive(true);
    setFuelReadings([]);
    lastFuelLapRef.current = 0;
  }, []);

  const reset = useCallback(() => {
    setActive(false);
    setFuelReadings([]);
    lastFuelLapRef.current = 0;
  }, []);

  const updateConfig = useCallback((patch: Partial<StrategyConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  // ── Compute fuel state ──
  const consumptionRate = computeFuelConsumptionRate(fuelReadings);
  const latestFuelReading = fuelReadings.length > 0 ? fuelReadings[fuelReadings.length - 1] : null;
  const currentFuelLevel = latestFuelReading?.gallons ?? 0;
  const fuelSource: DataSource = latestFuelReading?.source ?? "live";

  const fuel: FuelState = {
    currentLevel: currentFuelLevel,
    consumptionPerLap: consumptionRate,
    lapsRemaining: computeLapsRemaining(currentFuelLevel, consumptionRate),
    source: fuelSource,
    readings: fuelReadings,
  };

  const state: StrategyState = {
    config,
    fuel,
    active,
  };

  return {
    ...state,
    start,
    reset,
    updateConfig,
    setActive,
  };
}
```

- [ ] **Step 2: Commit**

```bash
git add web/src/hooks/useStrategy.ts
git commit -m "refactor(web): simplify useStrategy — remove stints, pits, pit window sim"
```

---

### Task 9: Simplify StrategyPanel

**Files:**
- Rewrite: `web/src/components/StrategyPanel.tsx`

- [ ] **Step 1: Rewrite StrategyPanel**

Replace the entire contents of `web/src/components/StrategyPanel.tsx` with a simplified version showing only fuel state:

```typescript
import type { StrategyState } from "../types/strategy";

interface StrategyPanelProps {
  state: StrategyState;
  onStart: () => void;
  onReset: () => void;
}

export function StrategyPanel({ state, onStart, onReset }: StrategyPanelProps) {
  if (!state.active) {
    return (
      <div className="strategy-panel">
        <div className="strategy-panel__header">
          <span className="strategy-panel__title">Strategy</span>
        </div>
        <div className="strategy-panel__start">
          <button className="strategy-panel__start-btn" onClick={onStart}>
            Start Tracking
          </button>
        </div>
      </div>
    );
  }

  const { fuel } = state;

  return (
    <div className="strategy-panel">
      <div className="strategy-panel__header">
        <span className="strategy-panel__title">Strategy</span>
        <button className="strategy-panel__reset-btn" onClick={onReset}>
          Reset
        </button>
      </div>
      <div className="strategy-panel__body">
        <div className="strategy-panel__fuel">
          <div className="strategy-panel__fuel-level">
            <span className="strategy-panel__label">Fuel</span>
            <span className="strategy-panel__value">
              {fuel.currentLevel.toFixed(1)} gal
            </span>
            <span className="strategy-panel__source">({fuel.source})</span>
          </div>
          <div className="strategy-panel__fuel-stats">
            <span>{fuel.consumptionPerLap.toFixed(2)} gal/lap</span>
            <span>
              {fuel.lapsRemaining === Infinity ? "--" : fuel.lapsRemaining} laps left
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add web/src/components/StrategyPanel.tsx
git commit -m "refactor(web): simplify StrategyPanel — fuel display only"
```

---

### Task 10: Simplify PitBoardView

**Files:**
- Modify: `web/src/components/PitBoardView.tsx`

- [ ] **Step 1: Rewrite PitBoardView**

Replace the entire contents of `web/src/components/PitBoardView.tsx` with a simplified version — keep fuel display and alerts, remove pit window and stint cells, add refuel history:

```typescript
import { useState, useEffect } from "react";
import type { Lap } from "../types/lap";
import type { StrategyState, RefuelEvent } from "../types/strategy";
import type { FiredAlert } from "../types/alerts";

const API = import.meta.env.VITE_GOPRO_API_URL ?? "";

interface PitBoardViewProps {
  lapTimer: {
    currentLapNumber: number;
    currentLapTime: number;
    laps: Lap[];
  };
  strategy: StrategyState;
  alerts: FiredAlert[];
  sessionId: number | null;
  onExit: () => void;
}

function formatLapTime(ms: number): string {
  if (ms <= 0) return "0:00.0";
  const minutes = Math.floor(ms / 60000);
  const seconds = Math.floor((ms % 60000) / 1000);
  const tenths = Math.floor((ms % 1000) / 100);
  return `${minutes}:${seconds.toString().padStart(2, "0")}.${tenths}`;
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function PitBoardView({ lapTimer, strategy, alerts, sessionId, onExit }: PitBoardViewProps) {
  const [alertIndex, setAlertIndex] = useState(0);
  const [refuels, setRefuels] = useState<RefuelEvent[]>([]);
  const unacknowledged = alerts.filter((a) => !a.acknowledged);

  // Fetch refuel events
  useEffect(() => {
    if (!sessionId) return;
    const fetchRefuels = async () => {
      try {
        const res = await fetch(`${API}/api/sessions/${sessionId}/refuels`);
        if (res.ok) {
          const data = await res.json();
          setRefuels(data.refuels);
        }
      } catch {
        // ignore fetch errors
      }
    };
    fetchRefuels();
    const interval = setInterval(fetchRefuels, 30000); // poll every 30s
    return () => clearInterval(interval);
  }, [sessionId]);

  useEffect(() => {
    if (unacknowledged.length <= 1) return;
    const interval = setInterval(() => {
      setAlertIndex((i) => (i + 1) % unacknowledged.length);
    }, 3000);
    return () => clearInterval(interval);
  }, [unacknowledged.length]);

  const activeAlert = unacknowledged.length > 0
    ? unacknowledged[alertIndex % unacknowledged.length]
    : null;

  const fuelDanger = strategy.fuel.lapsRemaining < 3 && strategy.fuel.lapsRemaining !== Infinity;

  const handlePopOut = () => {
    window.open(
      `${window.location.origin}${window.location.pathname}?pitboard=1`,
      "_blank",
      "width=1200,height=800",
    );
  };

  return (
    <div className="pitboard">
      <div className="pitboard-controls">
        <button className="pitboard-btn" onClick={handlePopOut} title="Open in new window">
          Pop Out
        </button>
        <button className="pitboard-btn" onClick={onExit} title="Return to dashboard">
          Exit
        </button>
      </div>

      <div className="pitboard-grid">
        <div className={`pitboard-cell pitboard-fuel${fuelDanger ? " pitboard-danger" : ""}`}>
          <span className="pitboard-label">FUEL</span>
          <span className="pitboard-value">
            {strategy.fuel.currentLevel.toFixed(1)} gal
          </span>
          <span className="pitboard-sub">
            {strategy.fuel.lapsRemaining === Infinity
              ? "— laps"
              : `${Math.floor(strategy.fuel.lapsRemaining)} laps rem`}
          </span>
        </div>

        <div
          className={`pitboard-cell pitboard-alerts${
            activeAlert?.severity === "critical" ? " pitboard-alert-critical" : ""
          }${activeAlert?.severity === "warning" ? " pitboard-alert-warning" : ""}`}
        >
          <span className="pitboard-label">
            ALERTS{unacknowledged.length > 1 ? ` (${alertIndex + 1}/${unacknowledged.length})` : ""}
          </span>
          <span className="pitboard-value">
            {activeAlert ? activeAlert.message : "None"}
          </span>
          <span className="pitboard-sub">
            {activeAlert ? activeAlert.severity.toUpperCase() : "All clear"}
          </span>
        </div>

        <div className="pitboard-cell pitboard-lap">
          <span className="pitboard-label">CURRENT LAP</span>
          <span className="pitboard-value pitboard-mono">
            {formatLapTime(lapTimer.currentLapTime)}
          </span>
          <span className="pitboard-sub">Lap #{lapTimer.currentLapNumber || "—"}</span>
        </div>

        <div className="pitboard-cell pitboard-total">
          <span className="pitboard-label">TOTAL LAPS</span>
          <span className="pitboard-value">{lapTimer.laps.length}</span>
          <span className="pitboard-sub">&nbsp;</span>
        </div>

        {refuels.length > 0 && (
          <div className="pitboard-cell pitboard-refuels">
            <span className="pitboard-label">REFUELS ({refuels.length})</span>
            <div className="pitboard-refuel-list">
              {refuels.map((r) => (
                <div key={r.id} className="pitboard-refuel-item">
                  {formatTime(r.detected_at)}: {r.fuel_start.toFixed(0)}% → {r.fuel_end.toFixed(0)}%
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add web/src/components/PitBoardView.tsx
git commit -m "refactor(web): simplify PitBoardView — remove pit window/stint, add refuel history"
```

---

### Task 11: Update App.tsx — Fix useStrategy Call and StrategyPanel Props

**Files:**
- Modify: `web/src/App.tsx`

- [ ] **Step 1: Update useStrategy call**

The `useStrategy` hook signature changed from 6 args to 2. In `web/src/App.tsx` around line 71, change:

```typescript
  const strategy = useStrategy(
    metrics,
    gps,
    lapTimer.laps,
    session.activeSession?.id ?? null,
    session.activeSession?.driver_id ?? null,
    session.activeSession?.driver_name ?? null,
  );
```

to:

```typescript
  const strategy = useStrategy(
    metrics,
    lapTimer.laps,
  );
```

- [ ] **Step 2: Update StrategyPanel props**

Around line 182, change the StrategyPanel usage from:

```tsx
          <StrategyPanel
            state={strategy}
            onStartRace={strategy.startRace}
            onReset={strategy.reset}
            onAddFuel={strategy.addManualFuel}
            onUpdateConfig={strategy.updateConfig}
          />
```

to:

```tsx
          <StrategyPanel
            state={strategy}
            onStart={strategy.start}
            onReset={strategy.reset}
          />
```

- [ ] **Step 3: Update PitBoardView props**

The PitBoardView now needs a `sessionId` prop. Find where `pitBoardStrategy` is passed (around line 201) — this depends on how the Shell component passes it through. We need to also pass `sessionId={session.activeSession?.id ?? null}` to wherever PitBoardView is rendered.

Check the Shell component to find the exact location and add `sessionId` prop.

- [ ] **Step 4: Remove unused import**

Remove the `GpsData` import from `useStrategy.ts` if it's no longer used. Also remove the `gps` param from `App.tsx`'s strategy call.

- [ ] **Step 5: Verify web compiles**

Run: `cd web && pnpm tsc --noEmit`
Expected: May have additional type errors in Shell.tsx or other components that reference strategy types — fix as needed.

- [ ] **Step 6: Commit**

```bash
git add web/src/App.tsx
git commit -m "refactor(web): update App.tsx for simplified strategy hook and panel"
```

---

### Task 12: Remove DriverPlanEditor and Simplify ScheduleBlock

**Files:**
- Delete: `web/src/components/events/DriverPlanEditor.tsx`
- Modify: `web/src/components/events/ScheduleBlock.tsx`

- [ ] **Step 1: Remove DriverPlanEditor import and usage from ScheduleBlock.tsx**

In `web/src/components/events/ScheduleBlock.tsx`:

1. Remove the import on line 4: `import { DriverPlanEditor } from "./DriverPlanEditor";`
2. Remove `onAddDriverPlan`, `onUpdateDriverPlan`, `onDeleteDriverPlan` from the props interface (lines 23-45)
3. Remove them from the destructured props (lines 57-59)
4. Remove the `showDriverPlan` variable (lines 71-72)
5. Remove the `{showDriverPlan && ...}` block at the bottom (lines 187-199)

- [ ] **Step 2: Delete DriverPlanEditor.tsx**

```bash
git rm web/src/components/events/DriverPlanEditor.tsx
```

- [ ] **Step 3: Fix any remaining references**

Search for `DriverPlanEditor`, `onAddDriverPlan`, `onUpdateDriverPlan`, `onDeleteDriverPlan` in the web source and remove any remaining references (likely in a parent component that passes these props to ScheduleBlock).

- [ ] **Step 4: Verify web compiles**

Run: `cd web && pnpm tsc --noEmit`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -A web/src/components/events/
git commit -m "refactor(web): remove DriverPlanEditor and driver plan props from ScheduleBlock"
```

---

### Task 13: Fix Remaining Compilation and Type Errors

**Files:**
- Various web/src files as needed

- [ ] **Step 1: Run full type check**

Run: `cd web && pnpm tsc --noEmit`

Fix any remaining errors — these will likely be:
- Components that pass old props (like `PitWindowStatus`, stint-related fields) to child components
- The Shell component passing strategy to PitBoardView with old interface
- Event hooks passing driver plan callbacks

- [ ] **Step 2: Run web tests**

Run: `cd web && pnpm test -- --run`
Expected: PASS

- [ ] **Step 3: Run full CI suite**

Run: `make ci`
Expected: PASS

- [ ] **Step 4: Commit any remaining fixes**

```bash
git add -A
git commit -m "fix(web): resolve remaining type errors from session simplification"
```

---

### Task 14: Final Verification and Push

- [ ] **Step 1: Run all tests**

Run: `make test`
Expected: PASS

- [ ] **Step 2: Run lint**

Run: `make lint`
Expected: PASS

- [ ] **Step 3: Push to Gitea**

```bash
git push origin main
```
