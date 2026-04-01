from __future__ import annotations

import sqlite3

import pytest
from fastapi.testclient import TestClient

from lemons_db import db as dbmod
from lemons_db.web.app import create_app


def _make_test_db() -> sqlite3.Connection:
    conn = sqlite3.connect(":memory:", check_same_thread=False)
    conn.execute("PRAGMA foreign_keys=ON")
    conn.row_factory = sqlite3.Row
    dbmod.migrate(conn)
    return conn


def _seed(conn: sqlite3.Connection) -> dict[str, int]:
    track_id = dbmod.upsert_track(conn, "Thunderhill Raceway", "Willows", "CA")
    track_id2 = dbmod.upsert_track(conn, "Sonoma Raceway", "Sonoma", "CA")

    event_id = dbmod.upsert_event(
        conn, 1001, track_id, "Thunderhill Classic 2023", "2023-05-20", "http://example.com", None
    )
    event_id2 = dbmod.upsert_event(
        conn, 1002, track_id2, "Sonoma Slalom 2022", "2022-09-10", None, None
    )

    team_id = dbmod.upsert_team(conn, "Speed Demons", "Portland", "OR")
    team_id2 = dbmod.upsert_team(conn, "Rust Bucket Racing", "Seattle", "WA")

    entry_id = dbmod.upsert_entry(conn, event_id, team_id, 42, "Honda", "Civic", 1999, "B")
    entry_id2 = dbmod.upsert_entry(conn, event_id, team_id2, 7, "Mazda", "Miata", 1994, "A")
    entry_id3 = dbmod.upsert_entry(conn, event_id2, team_id, 42, "Honda", "Civic", 1999, "B")

    dbmod.upsert_result(conn, entry_id, 1, 1, 250, 92000, 86400000)
    dbmod.upsert_result(conn, entry_id2, 2, 1, 248, 91500, 86300000)

    dbmod.insert_award(conn, entry_id, "Winner on Laps")
    dbmod.insert_award(conn, entry_id2, "Index of Effluency")

    return {
        "track_id": track_id,
        "track_id2": track_id2,
        "event_id": event_id,
        "event_id2": event_id2,
        "team_id": team_id,
        "team_id2": team_id2,
        "entry_id": entry_id,
        "entry_id2": entry_id2,
        "entry_id3": entry_id3,
    }


@pytest.fixture
def client():
    conn = _make_test_db()
    ids = _seed(conn)

    from collections.abc import AsyncGenerator
    from contextlib import asynccontextmanager

    @asynccontextmanager
    async def _test_lifespan(app: object) -> AsyncGenerator[None, None]:
        import fastapi

        assert isinstance(app, fastapi.FastAPI)
        app.state.db = conn
        yield

    app = create_app()
    app.router.lifespan_context = _test_lifespan

    with TestClient(app, raise_server_exceptions=True) as tc:
        tc.ids = ids  # type: ignore[attr-defined]
        yield tc
    conn.close()


def test_index_returns_200(client: TestClient) -> None:
    resp = client.get("/")
    assert resp.status_code == 200
    assert "Dashboard" in resp.text


def test_index_shows_stats(client: TestClient) -> None:
    resp = client.get("/")
    assert "Events" in resp.text
    assert "Teams" in resp.text


def test_events_returns_200(client: TestClient) -> None:
    resp = client.get("/events")
    assert resp.status_code == 200
    assert "Thunderhill Classic 2023" in resp.text


def test_events_year_filter(client: TestClient) -> None:
    resp = client.get("/events?year=2023")
    assert resp.status_code == 200
    assert "Thunderhill Classic 2023" in resp.text
    assert "Sonoma Slalom 2022" not in resp.text


def test_events_year_filter_no_match(client: TestClient) -> None:
    resp = client.get("/events?year=1999")
    assert resp.status_code == 200
    assert "No events found" in resp.text


def test_event_detail_returns_200(client: TestClient) -> None:
    event_id = client.ids["event_id"]  # type: ignore[attr-defined]
    resp = client.get(f"/events/{event_id}")
    assert resp.status_code == 200
    assert "Thunderhill Classic 2023" in resp.text
    assert "Speed Demons" in resp.text


def test_event_detail_shows_entries(client: TestClient) -> None:
    event_id = client.ids["event_id"]  # type: ignore[attr-defined]
    resp = client.get(f"/events/{event_id}")
    assert "Honda" in resp.text
    assert "Mazda" in resp.text


def test_teams_returns_200(client: TestClient) -> None:
    resp = client.get("/teams")
    assert resp.status_code == 200
    assert "Speed Demons" in resp.text
    assert "Rust Bucket Racing" in resp.text


def test_teams_search_filter(client: TestClient) -> None:
    resp = client.get("/teams?q=Speed")
    assert resp.status_code == 200
    assert "Speed Demons" in resp.text
    assert "Rust Bucket Racing" not in resp.text


def test_teams_state_filter(client: TestClient) -> None:
    resp = client.get("/teams?state=WA")
    assert resp.status_code == 200
    assert "Rust Bucket Racing" in resp.text
    assert "Speed Demons" not in resp.text


def test_team_detail_returns_200(client: TestClient) -> None:
    team_id = client.ids["team_id"]  # type: ignore[attr-defined]
    resp = client.get(f"/teams/{team_id}")
    assert resp.status_code == 200
    assert "Speed Demons" in resp.text


def test_team_detail_shows_history(client: TestClient) -> None:
    team_id = client.ids["team_id"]  # type: ignore[attr-defined]
    resp = client.get(f"/teams/{team_id}")
    assert "Thunderhill Classic 2023" in resp.text


def test_cars_returns_200(client: TestClient) -> None:
    resp = client.get("/cars")
    assert resp.status_code == 200
    assert "Honda" in resp.text
    assert "Mazda" in resp.text


def test_cars_search_returns_200(client: TestClient) -> None:
    resp = client.get("/cars/search")
    assert resp.status_code == 200


def test_cars_search_with_make(client: TestClient) -> None:
    resp = client.get("/cars/search?make=Honda")
    assert resp.status_code == 200
    assert "Honda" in resp.text
    assert "Mazda" not in resp.text


def test_tracks_returns_200(client: TestClient) -> None:
    resp = client.get("/tracks")
    assert resp.status_code == 200
    assert "Thunderhill Raceway" in resp.text
    assert "Sonoma Raceway" in resp.text


def test_track_detail_returns_200(client: TestClient) -> None:
    track_id = client.ids["track_id"]  # type: ignore[attr-defined]
    resp = client.get(f"/tracks/{track_id}")
    assert resp.status_code == 200
    assert "Thunderhill Raceway" in resp.text


def test_stats_returns_200(client: TestClient) -> None:
    resp = client.get("/stats")
    assert resp.status_code == 200
    assert "Top Cars" in resp.text
    assert "Top Teams" in resp.text
    assert "Awards" in resp.text


def test_query_page_returns_200(client: TestClient) -> None:
    resp = client.get("/query")
    assert resp.status_code == 200


def test_query_valid_select(client: TestClient) -> None:
    resp = client.get("/query?q=SELECT+id%2C+name+FROM+events")
    assert resp.status_code == 200
    assert "Thunderhill Classic 2023" in resp.text


def test_query_case_insensitive_select(client: TestClient) -> None:
    resp = client.get("/query?q=select+*+from+tracks")
    assert resp.status_code == 200
    assert "Thunderhill Raceway" in resp.text


def test_query_rejects_insert(client: TestClient) -> None:
    resp = client.get("/query?q=INSERT+INTO+tracks+(name)+VALUES+('hack')")
    assert resp.status_code == 200
    assert "Only SELECT queries are allowed" in resp.text


def test_query_rejects_drop(client: TestClient) -> None:
    resp = client.get("/query?q=DROP+TABLE+events")
    assert resp.status_code == 200
    assert "Only SELECT queries are allowed" in resp.text


def test_query_invalid_sql_shows_error(client: TestClient) -> None:
    resp = client.get("/query?q=SELECT+*+FROM+nonexistent_table_xyz")
    assert resp.status_code == 200
    assert "Error" in resp.text


def test_event_not_found_renders(client: TestClient) -> None:
    resp = client.get("/events/99999")
    assert resp.status_code == 200
    assert "not found" in resp.text.lower()


def test_team_not_found_renders(client: TestClient) -> None:
    resp = client.get("/teams/99999")
    assert resp.status_code == 200
    assert "not found" in resp.text.lower()


def test_track_not_found_renders(client: TestClient) -> None:
    resp = client.get("/tracks/99999")
    assert resp.status_code == 200
    assert "not found" in resp.text.lower()
