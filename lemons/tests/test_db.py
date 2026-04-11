from __future__ import annotations

import sqlite3

import pytest

from lemons_db import db as dbmod


@pytest.fixture
def conn():
    c = sqlite3.connect(":memory:")
    c.execute("PRAGMA foreign_keys=ON")
    c.row_factory = sqlite3.Row
    dbmod.migrate(c)
    yield c
    c.close()


def test_migrate_creates_tables(conn):
    tables = {
        row[0]
        for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
    }
    assert {"tracks", "events", "teams", "entries", "results", "awards"}.issubset(tables)


def test_upsert_track_idempotent(conn):
    id1 = dbmod.upsert_track(conn, "Thunderhill", "Willows", "CA")
    id2 = dbmod.upsert_track(conn, "Thunderhill", "Willows", "CA")
    assert id1 == id2


def test_upsert_track_different_names(conn):
    id1 = dbmod.upsert_track(conn, "Thunderhill", "Willows", "CA")
    id2 = dbmod.upsert_track(conn, "Sonoma Raceway", "Sonoma", "CA")
    assert id1 != id2


def test_upsert_event_returns_id(conn):
    track_id = dbmod.upsert_track(conn, "Barber", "Leeds", "AL")
    event_id = dbmod.upsert_event(
        conn, 372, track_id, "Shine Country Classic 2024", "2024-02-03", None, None
    )
    assert isinstance(event_id, int)
    assert event_id > 0


def test_upsert_event_idempotent(conn):
    track_id = dbmod.upsert_track(conn, "Barber", "Leeds", "AL")
    id1 = dbmod.upsert_event(
        conn, 372, track_id, "Shine Country Classic 2024", "2024-02-03", None, None
    )
    id2 = dbmod.upsert_event(
        conn, 372, track_id, "Shine Country Classic 2024", "2024-02-03", None, None
    )
    assert id1 == id2


def test_upsert_team_idempotent(conn):
    id1 = dbmod.upsert_team(conn, "Froning Farms", None, None)
    id2 = dbmod.upsert_team(conn, "Froning Farms", None, None)
    assert id1 == id2


def test_upsert_entry_returns_id(conn):
    track_id = dbmod.upsert_track(conn, "Barber", "Leeds", "AL")
    event_id = dbmod.upsert_event(conn, 1, track_id, "Test Race", None, None, None)
    team_id = dbmod.upsert_team(conn, "Team X", None, None)
    entry_id = dbmod.upsert_entry(conn, event_id, team_id, 13, "Bmw", "Bmw", 2006, "B")
    assert isinstance(entry_id, int)
    assert entry_id > 0


def test_upsert_entry_idempotent(conn):
    track_id = dbmod.upsert_track(conn, "Barber", "Leeds", "AL")
    event_id = dbmod.upsert_event(conn, 2, track_id, "Test Race 2", None, None, None)
    team_id = dbmod.upsert_team(conn, "Team Y", None, None)
    id1 = dbmod.upsert_entry(conn, event_id, team_id, 99, "Ford", "Escort", 1992, "C")
    id2 = dbmod.upsert_entry(conn, event_id, team_id, 99, "Ford", "Escort", 1992, "C")
    assert id1 == id2


def test_upsert_result(conn):
    track_id = dbmod.upsert_track(conn, "Barber", "Leeds", "AL")
    event_id = dbmod.upsert_event(conn, 3, track_id, "Test Race 3", None, None, None)
    team_id = dbmod.upsert_team(conn, "Team Z", None, None)
    entry_id = dbmod.upsert_entry(conn, event_id, team_id, 7, "Mazda", "Miata", 1990, "A")
    dbmod.upsert_result(conn, entry_id, 1, 1, 247, 95000, 86400000)
    row = conn.execute("SELECT * FROM results WHERE entry_id = ?", (entry_id,)).fetchone()
    assert row["finish_position"] == 1
    assert row["laps_completed"] == 247


def test_insert_award(conn):
    track_id = dbmod.upsert_track(conn, "Barber", "Leeds", "AL")
    event_id = dbmod.upsert_event(conn, 4, track_id, "Test Race 4", None, None, None)
    team_id = dbmod.upsert_team(conn, "Team W", None, None)
    entry_id = dbmod.upsert_entry(conn, event_id, team_id, 42, "Honda", "Civic", 1999, "C")
    dbmod.insert_award(conn, entry_id, "Winner on Laps")
    row = conn.execute("SELECT * FROM awards WHERE entry_id = ?", (entry_id,)).fetchone()
    assert row["award_type"] == "Winner on Laps"


def test_migrate_creates_indexes(conn):
    indexes = {
        row[0]
        for row in conn.execute("SELECT name FROM sqlite_master WHERE type='index'").fetchall()
    }
    assert "idx_events_track_id" in indexes
    assert "idx_entries_event_id" in indexes
    assert "idx_awards_entry_id" in indexes
