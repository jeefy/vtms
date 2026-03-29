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
