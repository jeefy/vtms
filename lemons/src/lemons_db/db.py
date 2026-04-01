"""SQLite connection management and schema for lemons_db."""

from __future__ import annotations

import sqlite3

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS tracks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  city TEXT,
  state TEXT,
  miles REAL
);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id INTEGER UNIQUE,
  track_id INTEGER REFERENCES tracks(id),
  name TEXT NOT NULL,
  date TEXT,
  source_url TEXT,
  speedhive_url TEXT
);

CREATE TABLE IF NOT EXISTS teams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  city TEXT,
  state TEXT,
  UNIQUE(name, city, state)
);

CREATE TABLE IF NOT EXISTS entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES events(id),
  team_id INTEGER NOT NULL REFERENCES teams(id),
  car_number INTEGER,
  car_make TEXT,
  car_model TEXT,
  car_year INTEGER,
  car_class TEXT,
  UNIQUE(event_id, team_id, car_number)
);

CREATE TABLE IF NOT EXISTS results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id INTEGER NOT NULL UNIQUE REFERENCES entries(id),
  finish_position INTEGER,
  class_position INTEGER,
  laps_completed INTEGER,
  best_lap_ms INTEGER,
  total_time_ms INTEGER
);

CREATE TABLE IF NOT EXISTS awards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id INTEGER NOT NULL REFERENCES entries(id),
  award_type TEXT NOT NULL
);
"""

INDEXES_SQL = """
CREATE INDEX IF NOT EXISTS idx_events_track_id ON events(track_id);
CREATE INDEX IF NOT EXISTS idx_events_date ON events(date);
CREATE INDEX IF NOT EXISTS idx_entries_event_id ON entries(event_id);
CREATE INDEX IF NOT EXISTS idx_entries_team_id ON entries(team_id);
CREATE INDEX IF NOT EXISTS idx_results_entry_id ON results(entry_id);
CREATE INDEX IF NOT EXISTS idx_awards_entry_id ON awards(entry_id);
CREATE INDEX IF NOT EXISTS idx_awards_award_type ON awards(award_type);
"""


def get_db(db_path: str) -> sqlite3.Connection:
    """Open a SQLite connection with WAL mode and foreign keys enabled."""
    conn = sqlite3.connect(db_path)
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    conn.row_factory = sqlite3.Row
    return conn


def migrate(conn: sqlite3.Connection) -> None:
    """Create all tables and indexes if they don't exist."""
    for statement in SCHEMA_SQL.strip().split(";"):
        stmt = statement.strip()
        if stmt:
            conn.execute(stmt)
    for statement in INDEXES_SQL.strip().split(";"):
        stmt = statement.strip()
        if stmt:
            conn.execute(stmt)
    conn.commit()


def upsert_track(
    conn: sqlite3.Connection,
    name: str,
    city: str | None,
    state: str | None,
) -> int:
    """Insert track if not exists and return its id."""
    conn.execute(
        "INSERT OR IGNORE INTO tracks (name, city, state) VALUES (?, ?, ?)",
        (name, city, state),
    )
    conn.commit()
    row = conn.execute("SELECT id FROM tracks WHERE name = ?", (name,)).fetchone()
    return int(row["id"])


def upsert_event(
    conn: sqlite3.Connection,
    source_id: int,
    track_id: int | None,
    name: str,
    date: str | None,
    source_url: str | None,
    speedhive_url: str | None,
) -> int:
    """Insert event if not exists and return its id."""
    conn.execute(
        """
        INSERT OR IGNORE INTO events
          (source_id, track_id, name, date, source_url, speedhive_url)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (source_id, track_id, name, date, source_url, speedhive_url),
    )
    conn.commit()
    row = conn.execute("SELECT id FROM events WHERE source_id = ?", (source_id,)).fetchone()
    return int(row["id"])


def upsert_team(
    conn: sqlite3.Connection,
    name: str,
    city: str | None,
    state: str | None,
) -> int:
    """Insert team if not exists and return its id."""
    conn.execute(
        "INSERT OR IGNORE INTO teams (name, city, state) VALUES (?, ?, ?)",
        (name, city, state),
    )
    conn.commit()
    row = conn.execute(
        "SELECT id FROM teams WHERE name = ? AND city IS ? AND state IS ?",
        (name, city, state),
    ).fetchone()
    return int(row["id"])


def upsert_entry(
    conn: sqlite3.Connection,
    event_id: int,
    team_id: int,
    car_number: int | None,
    car_make: str | None,
    car_model: str | None,
    car_year: int | None,
    car_class: str | None,
) -> int:
    """Insert entry if not exists and return its id."""
    conn.execute(
        """
        INSERT OR IGNORE INTO entries
          (event_id, team_id, car_number, car_make, car_model, car_year, car_class)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (event_id, team_id, car_number, car_make, car_model, car_year, car_class),
    )
    conn.commit()
    row = conn.execute(
        "SELECT id FROM entries WHERE event_id = ? AND team_id = ? AND car_number IS ?",
        (event_id, team_id, car_number),
    ).fetchone()
    return int(row["id"])


def upsert_result(
    conn: sqlite3.Connection,
    entry_id: int,
    finish_position: int | None,
    class_position: int | None,
    laps_completed: int | None,
    best_lap_ms: int | None,
    total_time_ms: int | None,
) -> None:
    conn.execute(
        """
        INSERT INTO results
          (entry_id, finish_position, class_position, laps_completed, best_lap_ms, total_time_ms)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(entry_id) DO UPDATE SET
            finish_position = COALESCE(excluded.finish_position, finish_position),
            class_position  = COALESCE(excluded.class_position, class_position),
            laps_completed  = COALESCE(excluded.laps_completed, laps_completed),
            best_lap_ms     = COALESCE(excluded.best_lap_ms, best_lap_ms),
            total_time_ms   = COALESCE(excluded.total_time_ms, total_time_ms)
        """,
        (entry_id, finish_position, class_position, laps_completed, best_lap_ms, total_time_ms),
    )
    conn.commit()


def insert_award(conn: sqlite3.Connection, entry_id: int, award_type: str) -> None:
    """Insert an award record."""
    conn.execute(
        "INSERT INTO awards (entry_id, award_type) VALUES (?, ?)",
        (entry_id, award_type),
    )
    conn.commit()
