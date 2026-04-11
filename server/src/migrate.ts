import { pool } from "./db.js";

/* ------------------------------------------------------------------ *
 *  Versioned migrations                                               *
 *                                                                     *
 *  Each entry is [version, description, sql].  `runMigrations` will   *
 *  execute only those whose version is > the currently‑recorded max.  *
 * ------------------------------------------------------------------ */

interface Migration {
  version: number;
  description: string;
  sql: string;
}

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    description: "initial schema — drivers, sessions, laps, samples, sectors, stints, pit_stops",
    sql: `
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

CREATE TABLE IF NOT EXISTS stints (
  id BIGSERIAL PRIMARY KEY,
  session_id BIGINT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  stint_number INTEGER NOT NULL,
  driver_id BIGINT REFERENCES drivers(id),
  start_time TIMESTAMPTZ NOT NULL,
  end_time TIMESTAMPTZ,
  start_lap INTEGER,
  end_lap INTEGER,
  start_fuel REAL,
  end_fuel REAL,
  degradation_slope REAL,
  degradation_r_squared REAL,
  degradation_baseline REAL,
  UNIQUE(session_id, stint_number)
);

CREATE TABLE IF NOT EXISTS pit_stops (
  id BIGSERIAL PRIMARY KEY,
  session_id BIGINT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  in_time TIMESTAMPTZ NOT NULL,
  out_time TIMESTAMPTZ,
  duration_ms INTEGER,
  fuel_added REAL,
  tires_changed BOOLEAN NOT NULL DEFAULT false,
  next_driver_id BIGINT REFERENCES drivers(id)
);

CREATE INDEX IF NOT EXISTS idx_stints_session ON stints(session_id);
CREATE INDEX IF NOT EXISTS idx_pit_stops_session ON pit_stops(session_id);
`,
  },
  {
    version: 2,
    description: "events, event_sessions, schedule_blocks, driver_plans",
    sql: `
CREATE TABLE IF NOT EXISTS events (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  track VARCHAR(255),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS event_sessions (
  event_id BIGINT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  session_id BIGINT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (event_id, session_id)
);

CREATE TABLE IF NOT EXISTS schedule_blocks (
  id BIGSERIAL PRIMARY KEY,
  event_id BIGINT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  day_offset INTEGER NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  label VARCHAR(255) NOT NULL,
  block_type VARCHAR(50) NOT NULL DEFAULT 'other',
  session_id BIGINT REFERENCES sessions(id) ON DELETE SET NULL,
  notes TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE(event_id, day_offset, sort_order)
);

CREATE TABLE IF NOT EXISTS driver_plans (
  id BIGSERIAL PRIMARY KEY,
  event_id BIGINT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  schedule_block_id BIGINT NOT NULL REFERENCES schedule_blocks(id) ON DELETE CASCADE,
  driver_id BIGINT NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
  stint_order INTEGER NOT NULL,
  planned_laps INTEGER,
  notes TEXT,
  UNIQUE(schedule_block_id, stint_order)
);

CREATE INDEX IF NOT EXISTS idx_events_date ON events(start_date DESC);
CREATE INDEX IF NOT EXISTS idx_event_sessions_event ON event_sessions(event_id);
CREATE INDEX IF NOT EXISTS idx_event_sessions_session ON event_sessions(session_id);
CREATE INDEX IF NOT EXISTS idx_schedule_blocks_event ON schedule_blocks(event_id);
CREATE INDEX IF NOT EXISTS idx_driver_plans_block ON driver_plans(schedule_block_id);
CREATE INDEX IF NOT EXISTS idx_driver_plans_event ON driver_plans(event_id);
`,
  },
  {
    version: 3,
    description: "checklist templates, event checklist items, checklist runs",
    sql: `
CREATE TABLE IF NOT EXISTS checklist_templates (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS checklist_template_items (
  id BIGSERIAL PRIMARY KEY,
  template_id BIGINT NOT NULL REFERENCES checklist_templates(id) ON DELETE CASCADE,
  label VARCHAR(255) NOT NULL,
  category VARCHAR(100),
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS checklist_runs (
  id BIGSERIAL PRIMARY KEY,
  event_id BIGINT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  template_id BIGINT REFERENCES checklist_templates(id) ON DELETE SET NULL,
  template_name VARCHAR(255) NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  signed_off_by VARCHAR(255),
  signed_off_at TIMESTAMPTZ,
  status VARCHAR(20) NOT NULL DEFAULT 'in_progress'
);

CREATE TABLE IF NOT EXISTS event_checklist_items (
  id BIGSERIAL PRIMARY KEY,
  event_id BIGINT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  label VARCHAR(255) NOT NULL,
  category VARCHAR(100),
  checked BOOLEAN NOT NULL DEFAULT FALSE,
  checked_at TIMESTAMPTZ,
  checked_by VARCHAR(255),
  sort_order INTEGER NOT NULL DEFAULT 0,
  source_template_id BIGINT REFERENCES checklist_templates(id) ON DELETE SET NULL,
  run_id BIGINT REFERENCES checklist_runs(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_checklist_template_items_template ON checklist_template_items(template_id);
CREATE INDEX IF NOT EXISTS idx_event_checklist_items_event ON event_checklist_items(event_id);
CREATE INDEX IF NOT EXISTS idx_checklist_runs_event ON checklist_runs(event_id);
CREATE INDEX IF NOT EXISTS idx_event_checklist_items_run ON event_checklist_items(run_id);
`,
  },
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
];

export async function runMigrations(): Promise<void> {
  const client = await pool.connect();
  try {
    // Ensure the version-tracking table exists
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_version (
        version INTEGER PRIMARY KEY,
        description TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const { rows } = await client.query(
      "SELECT COALESCE(MAX(version), 0) AS current FROM schema_version",
    );
    const current = rows[0].current as number;

    const pending = MIGRATIONS.filter((m) => m.version > current);
    if (pending.length === 0) {
      console.log(`[migrate] Schema is up to date (v${current})`);
      return;
    }

    for (const m of pending) {
      await client.query("BEGIN");
      try {
        await client.query(m.sql);
        await client.query(
          "INSERT INTO schema_version (version, description) VALUES ($1, $2)",
          [m.version, m.description],
        );
        await client.query("COMMIT");
        console.log(`[migrate] Applied v${m.version}: ${m.description}`);
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      }
    }

    console.log(`[migrate] Migrations complete (v${current} → v${pending[pending.length - 1].version})`);
  } finally {
    client.release();
  }
}
