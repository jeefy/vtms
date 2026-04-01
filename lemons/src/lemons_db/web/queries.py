"""SQL query helper functions for the lemons_db web UI."""

from __future__ import annotations

import sqlite3


def dashboard_stats(conn: sqlite3.Connection) -> sqlite3.Row:
    """Return aggregate counts for the dashboard."""
    return conn.execute(
        """
        SELECT
            (SELECT COUNT(*) FROM events) AS total_events,
            (SELECT COUNT(*) FROM teams) AS total_teams,
            (SELECT COUNT(*) FROM entries) AS total_entries,
            (SELECT COUNT(*) FROM tracks) AS total_tracks
        """
    ).fetchone()


def recent_events(conn: sqlite3.Connection, limit: int = 10) -> list[sqlite3.Row]:
    """Return the most recent events with track info."""
    return conn.execute(
        """
        SELECT e.id, e.name, e.date, e.source_url, e.speedhive_url,
               t.name AS track_name, t.city, t.state
        FROM events e
        LEFT JOIN tracks t ON e.track_id = t.id
        ORDER BY e.date DESC NULLS LAST
        LIMIT ?
        """,
        (limit,),
    ).fetchall()


def list_events(
    conn: sqlite3.Connection,
    year: int | None = None,
    track: str | None = None,
) -> list[sqlite3.Row]:
    """Return events, optionally filtered by year and/or track name."""
    conditions: list[str] = []
    params: list[object] = []

    if year is not None:
        conditions.append("strftime('%Y', e.date) = ?")
        params.append(str(year))

    if track:
        conditions.append("t.name LIKE ?")
        params.append(f"%{track}%")

    where = ("WHERE " + " AND ".join(conditions)) if conditions else ""

    return conn.execute(
        f"""
        SELECT e.id, e.name, e.date, e.source_url, e.speedhive_url,
               t.name AS track_name, t.city, t.state,
               COUNT(en.id) AS entry_count
        FROM events e
        LEFT JOIN tracks t ON e.track_id = t.id
        LEFT JOIN entries en ON en.event_id = e.id
        {where}
        GROUP BY e.id
        ORDER BY e.date DESC NULLS LAST
        """,
        params,
    ).fetchall()


def event_detail(conn: sqlite3.Connection, event_id: int) -> sqlite3.Row | None:
    """Return event info row."""
    return conn.execute(
        """
        SELECT e.id, e.name, e.date, e.source_url, e.speedhive_url,
               t.name AS track_name, t.city, t.state
        FROM events e
        LEFT JOIN tracks t ON e.track_id = t.id
        WHERE e.id = ?
        """,
        (event_id,),
    ).fetchone()


def event_entries(conn: sqlite3.Connection, event_id: int) -> list[sqlite3.Row]:
    return conn.execute(
        """
        SELECT
            en.id AS entry_id,
            en.car_number,
            en.car_make,
            en.car_model,
            en.car_year,
            en.car_class,
            t.id AS team_id,
            t.name AS team_name,
            t.city AS team_city,
            t.state AS team_state,
            r.finish_position,
            r.class_position,
            r.laps_completed,
            r.best_lap_ms,
            r.total_time_ms,
            GROUP_CONCAT(a.award_type, ', ') AS awards
        FROM entries en
        JOIN teams t ON en.team_id = t.id
        LEFT JOIN results r ON r.entry_id = en.id
        LEFT JOIN awards a ON a.entry_id = en.id
        WHERE en.event_id = ?
        GROUP BY en.id
        ORDER BY r.finish_position ASC NULLS LAST, en.car_number ASC NULLS LAST
        """,
        (event_id,),
    ).fetchall()


def list_teams(
    conn: sqlite3.Connection,
    q: str | None = None,
    state: str | None = None,
) -> list[sqlite3.Row]:
    """Return teams, optionally filtered by name search and/or state."""
    conditions: list[str] = []
    params: list[object] = []

    if q:
        conditions.append("t.name LIKE ?")
        params.append(f"%{q}%")

    if state:
        conditions.append("t.state = ?")
        params.append(state)

    where = ("WHERE " + " AND ".join(conditions)) if conditions else ""

    return conn.execute(
        f"""
        SELECT t.id, t.name, t.city, t.state,
               COUNT(DISTINCT en.event_id) AS event_count
        FROM teams t
        LEFT JOIN entries en ON en.team_id = t.id
        {where}
        GROUP BY t.id
        ORDER BY t.name ASC
        """,
        params,
    ).fetchall()


def team_detail(conn: sqlite3.Connection, team_id: int) -> sqlite3.Row | None:
    """Return team info row."""
    return conn.execute(
        "SELECT id, name, city, state FROM teams WHERE id = ?",
        (team_id,),
    ).fetchone()


def team_entries(conn: sqlite3.Connection, team_id: int) -> list[sqlite3.Row]:
    return conn.execute(
        """
        SELECT
            en.id AS entry_id,
            en.car_number,
            en.car_make,
            en.car_model,
            en.car_year,
            en.car_class,
            e.id AS event_id,
            e.name AS event_name,
            e.date AS event_date,
            tr.name AS track_name,
            r.finish_position,
            r.laps_completed,
            r.best_lap_ms,
            GROUP_CONCAT(a.award_type, ', ') AS awards
        FROM entries en
        JOIN events e ON en.event_id = e.id
        LEFT JOIN tracks tr ON e.track_id = tr.id
        LEFT JOIN results r ON r.entry_id = en.id
        LEFT JOIN awards a ON a.entry_id = en.id
        WHERE en.team_id = ?
        GROUP BY en.id
        ORDER BY e.date DESC NULLS LAST
        """,
        (team_id,),
    ).fetchall()


def car_leaderboard(conn: sqlite3.Connection) -> list[sqlite3.Row]:
    """Return car make+model combinations sorted by entry count."""
    return conn.execute(
        """
        SELECT car_make, car_model,
               COUNT(*) AS entry_count,
               COUNT(DISTINCT event_id) AS event_count,
               MIN(car_year) AS year_min,
               MAX(car_year) AS year_max
        FROM entries
        WHERE car_make IS NOT NULL
        GROUP BY car_make, car_model
        ORDER BY entry_count DESC, car_make ASC, car_model ASC
        """
    ).fetchall()


def car_search(
    conn: sqlite3.Connection,
    make: str | None = None,
    model: str | None = None,
    year_min: int | None = None,
    year_max: int | None = None,
) -> list[sqlite3.Row]:
    conditions: list[str] = []
    params: list[object] = []

    if make:
        conditions.append("en.car_make LIKE ?")
        params.append(f"%{make}%")

    if model:
        conditions.append("en.car_model LIKE ?")
        params.append(f"%{model}%")

    if year_min is not None:
        conditions.append("en.car_year >= ?")
        params.append(year_min)

    if year_max is not None:
        conditions.append("en.car_year <= ?")
        params.append(year_max)

    where = ("WHERE " + " AND ".join(conditions)) if conditions else ""

    return conn.execute(
        f"""
        SELECT en.id AS entry_id,
               en.car_make, en.car_model, en.car_year, en.car_class,
               en.car_number,
               t.id AS team_id, t.name AS team_name,
               e.id AS event_id, e.name AS event_name, e.date AS event_date,
               r.finish_position,
               r.best_lap_ms
        FROM entries en
        JOIN teams t ON en.team_id = t.id
        JOIN events e ON en.event_id = e.id
        LEFT JOIN results r ON r.entry_id = en.id
        {where}
        ORDER BY en.car_make ASC NULLS LAST, en.car_model ASC NULLS LAST,
                 en.car_year ASC NULLS LAST, e.date DESC NULLS LAST
        """,
        params,
    ).fetchall()


def list_tracks(conn: sqlite3.Connection) -> list[sqlite3.Row]:
    """Return all tracks with their event counts."""
    return conn.execute(
        """
        SELECT t.id, t.name, t.city, t.state,
               COUNT(e.id) AS event_count
        FROM tracks t
        LEFT JOIN events e ON e.track_id = t.id
        GROUP BY t.id
        ORDER BY t.name ASC
        """
    ).fetchall()


def track_detail(conn: sqlite3.Connection, track_id: int) -> sqlite3.Row | None:
    """Return track info row."""
    return conn.execute(
        "SELECT id, name, city, state FROM tracks WHERE id = ?",
        (track_id,),
    ).fetchone()


def track_events(conn: sqlite3.Connection, track_id: int) -> list[sqlite3.Row]:
    """Return all events at a track."""
    return conn.execute(
        """
        SELECT e.id, e.name, e.date, e.source_url,
               COUNT(en.id) AS entry_count
        FROM events e
        LEFT JOIN entries en ON en.event_id = e.id
        WHERE e.track_id = ?
        GROUP BY e.id
        ORDER BY e.date DESC NULLS LAST
        """,
        (track_id,),
    ).fetchall()


def aggregate_stats(conn: sqlite3.Connection) -> dict[str, list[sqlite3.Row]]:
    """Return aggregate stats: top cars, top teams, awards breakdown, state counts."""
    top_cars = conn.execute(
        """
        SELECT car_make, car_model, COUNT(*) AS entry_count
        FROM entries
        WHERE car_make IS NOT NULL
        GROUP BY car_make, car_model
        ORDER BY entry_count DESC
        LIMIT 20
        """
    ).fetchall()

    top_teams = conn.execute(
        """
        SELECT t.id, t.name, t.state, COUNT(en.id) AS entry_count,
               COUNT(DISTINCT en.event_id) AS event_count
        FROM teams t
        JOIN entries en ON en.team_id = t.id
        GROUP BY t.id
        ORDER BY entry_count DESC
        LIMIT 20
        """
    ).fetchall()

    awards_breakdown = conn.execute(
        """
        SELECT a.award_type, COUNT(*) AS award_count
        FROM awards a
        GROUP BY a.award_type
        ORDER BY award_count DESC
        """
    ).fetchall()

    state_counts = conn.execute(
        """
        SELECT t.state, COUNT(DISTINCT t.id) AS team_count,
               COUNT(en.id) AS entry_count
        FROM teams t
        JOIN entries en ON en.team_id = t.id
        WHERE t.state IS NOT NULL
        GROUP BY t.state
        ORDER BY entry_count DESC
        LIMIT 20
        """
    ).fetchall()

    return {
        "top_cars": top_cars,
        "top_teams": top_teams,
        "awards_breakdown": awards_breakdown,
        "state_counts": state_counts,
    }
