from __future__ import annotations

import asyncio
import sqlite3
from unittest.mock import AsyncMock

from lemons_db import db as dbmod
from lemons_db.scraper.speedhive import (
    SpeedHiveClient,
    fetch_classification,
    fetch_event_sessions,
    fetch_org_events,
    format_lap_time,
    format_total_time,
    match_speedhive_events,
    parse_time_to_ms,
)


def _make_db() -> sqlite3.Connection:
    conn = sqlite3.connect(":memory:", check_same_thread=False)
    conn.execute("PRAGMA foreign_keys=ON")
    conn.row_factory = sqlite3.Row
    dbmod.migrate(conn)
    return conn


_SAMPLE_CLASSIFICATION = {
    "type": "race",
    "bestLap": {"lapNumber": 42, "name": "Speed Demons", "lapTime": "02:00.930", "speed": 120.5},
    "classes": [],
    "rows": [
        {
            "position": 1,
            "startNumber": "42",
            "name": "Speed Demons",
            "resultClass": "B",
            "positionInClass": 1,
            "numberOfLaps": 250,
            "bestTime": "02:00.930",
            "totalTime": "14:03:45.514",
            "bestSpeed": 120.5,
            "bestLap": 42,
            "status": "Finished",
            "isQualified": True,
        },
        {
            "position": 2,
            "startNumber": "7",
            "name": "Rust Bucket Racing",
            "resultClass": "A",
            "positionInClass": 1,
            "numberOfLaps": 248,
            "bestTime": "02:01.500",
            "totalTime": "14:03:30.000",
            "bestSpeed": 119.0,
            "bestLap": 38,
            "status": "Finished",
            "isQualified": True,
        },
        {
            "position": 3,
            "startNumber": "99",
            "name": "No Time Team",
            "resultClass": "C",
            "positionInClass": 1,
            "numberOfLaps": 200,
            "bestTime": None,
            "totalTime": None,
            "bestSpeed": 0,
            "bestLap": 0,
            "status": "DNF",
            "isQualified": False,
        },
    ],
}

_SAMPLE_SESSIONS_RESPONSE = {
    "sessions": [],
    "groups": [
        {
            "sessions": [
                {"id": 1001, "name": "Qualifying", "type": "qualify", "resultStatus": "Final"},
                {"id": 1002, "name": "Race Day 1", "type": "race", "resultStatus": "Final"},
                {"id": 1003, "name": "Race Day 2", "type": "race", "resultStatus": "Final"},
            ]
        }
    ],
}

_SAMPLE_ORG_EVENTS = [
    {
        "id": 5001,
        "name": "Thunderhill Classique 2023",
        "startDate": "2023-05-20T00:00:00Z",
        "location": {"name": "Thunderhill Raceway", "length": 3.0, "lengthUnit": "miles"},
        "sessions": None,
    },
    {
        "id": 5002,
        "name": "Sonoma Spring 2022",
        "startDate": "2022-09-10T00:00:00Z",
        "location": {"name": "Sonoma Raceway", "length": 2.52, "lengthUnit": "miles"},
        "sessions": None,
    },
    {
        "id": 5003,
        "name": "Unmatched Event 2021",
        "startDate": "2021-01-01T00:00:00Z",
        "location": {"name": "Unknown Track", "length": 1.5, "lengthUnit": "miles"},
        "sessions": None,
    },
]


class TestParseTimeToMs:
    def test_mm_ss_mmm(self):
        assert parse_time_to_ms("02:00.930") == 120930

    def test_hh_mm_ss_mmm(self):
        assert parse_time_to_ms("14:03:45.514") == 50625514

    def test_ss_mmm_only(self):
        assert parse_time_to_ms("45.123") == 45123

    def test_one_minute(self):
        assert parse_time_to_ms("1:30.000") == 90000

    def test_zero_ms(self):
        assert parse_time_to_ms("01:00.000") == 60000

    def test_none_input(self):
        assert parse_time_to_ms(None) is None

    def test_empty_string(self):
        assert parse_time_to_ms("") is None

    def test_whitespace_string(self):
        assert parse_time_to_ms("   ") is None

    def test_ms_padding(self):
        assert parse_time_to_ms("00:01.5") == 1500

    def test_full_race_time(self):
        assert parse_time_to_ms("14:03:45.514") == (14 * 3600 + 3 * 60 + 45) * 1000 + 514

    def test_invalid_string(self):
        assert parse_time_to_ms("not-a-time") is None

    def test_no_fractional(self):
        assert parse_time_to_ms("02:30") == 150000


class TestFormatHelpers:
    def test_format_lap_time_none(self):
        assert format_lap_time(None) == "—"

    def test_format_lap_time_value(self):
        assert format_lap_time(120930) == "2:00.930"

    def test_format_total_time_none(self):
        assert format_total_time(None) == "—"

    def test_format_total_time_value(self):
        assert format_total_time(50625514) == "14:03:45"


class TestMatchSpeedHiveEvents:
    def _seed_db(self, conn: sqlite3.Connection) -> dict:
        track_id = dbmod.upsert_track(conn, "Thunderhill Raceway", "Willows", "CA")
        track_id2 = dbmod.upsert_track(conn, "Sonoma Raceway", "Sonoma", "CA")
        event_id = dbmod.upsert_event(
            conn, 1001, track_id, "Thunderhill Classic 2023", "2023-05-20", None, None
        )
        event_id2 = dbmod.upsert_event(
            conn, 1002, track_id2, "Sonoma Slalom 2022", "2022-09-10", None, None
        )
        return {"event_id": event_id, "event_id2": event_id2}

    def test_matches_by_date_and_track(self):
        conn = _make_db()
        ids = self._seed_db(conn)
        matched = match_speedhive_events(conn, _SAMPLE_ORG_EVENTS)
        event_ids_matched = {db_id for _, db_id in matched}
        assert ids["event_id"] in event_ids_matched
        assert ids["event_id2"] in event_ids_matched

    def test_no_match_for_unmatched_event(self):
        conn = _make_db()
        self._seed_db(conn)
        unmatched = [_SAMPLE_ORG_EVENTS[2]]
        matched = match_speedhive_events(conn, unmatched)
        assert len(matched) == 0

    def test_date_proximity_one_day_off(self):
        conn = _make_db()
        track_id = dbmod.upsert_track(conn, "Some Track", "City", "CA")
        event_id = dbmod.upsert_event(conn, 2001, track_id, "Race 2023", "2023-06-15", None, None)
        sh_events = [
            {
                "id": 9001,
                "name": "Some Race",
                "startDate": "2023-06-16T00:00:00Z",
                "location": {"name": "Some Track", "length": 2.0, "lengthUnit": "miles"},
            }
        ]
        matched = match_speedhive_events(conn, sh_events)
        assert any(db_id == event_id for _, db_id in matched)

    def test_empty_sh_events(self):
        conn = _make_db()
        self._seed_db(conn)
        matched = match_speedhive_events(conn, [])
        assert matched == []

    def test_sh_event_missing_date(self):
        conn = _make_db()
        self._seed_db(conn)
        sh_events = [
            {"id": 9999, "name": "No Date Event", "location": {"name": "Thunderhill Raceway"}}
        ]
        matched = match_speedhive_events(conn, sh_events)
        assert len(matched) == 0


class TestSpeedHiveClientMocked:
    def test_fetch_org_events_returns_list(self):
        client = SpeedHiveClient.__new__(SpeedHiveClient)
        client.get_json = AsyncMock(return_value=_SAMPLE_ORG_EVENTS)
        result = asyncio.run(fetch_org_events(client, org_id=145414))
        assert isinstance(result, list)
        assert len(result) == 3
        assert result[0]["id"] == 5001

    def test_fetch_org_events_paginates(self):
        client = SpeedHiveClient.__new__(SpeedHiveClient)
        page1 = [{"id": i} for i in range(5)]
        page2 = [{"id": i} for i in range(5, 8)]
        client.get_json = AsyncMock(side_effect=[page1, page2])
        result = asyncio.run(fetch_org_events(client, limit=5))
        assert len(result) == 8

    def test_fetch_org_events_empty_stops(self):
        client = SpeedHiveClient.__new__(SpeedHiveClient)
        client.get_json = AsyncMock(return_value=[])
        result = asyncio.run(fetch_org_events(client))
        assert result == []

    def test_fetch_event_sessions_flattens_groups(self):
        client = SpeedHiveClient.__new__(SpeedHiveClient)
        client.get_json = AsyncMock(return_value=_SAMPLE_SESSIONS_RESPONSE)
        sessions = asyncio.run(fetch_event_sessions(client, 5001))
        assert len(sessions) == 3
        types = {s["type"] for s in sessions}
        assert "qualify" in types
        assert "race" in types

    def test_fetch_event_sessions_non_dict_returns_empty(self):
        client = SpeedHiveClient.__new__(SpeedHiveClient)
        client.get_json = AsyncMock(return_value=[])
        sessions = asyncio.run(fetch_event_sessions(client, 5001))
        assert sessions == []

    def test_fetch_classification_returns_dict(self):
        client = SpeedHiveClient.__new__(SpeedHiveClient)
        client.get_json = AsyncMock(return_value=_SAMPLE_CLASSIFICATION)
        result = asyncio.run(fetch_classification(client, 1002))
        assert result["type"] == "race"
        assert len(result["rows"]) == 3

    def test_fetch_classification_non_dict_returns_empty(self):
        client = SpeedHiveClient.__new__(SpeedHiveClient)
        client.get_json = AsyncMock(return_value=None)
        result = asyncio.run(fetch_classification(client, 1002))
        assert result == {}


class TestClassificationParsing:
    def test_row_times_parsed(self):
        rows = _SAMPLE_CLASSIFICATION["rows"]
        row = rows[0]
        assert parse_time_to_ms(row["bestTime"]) == 120930
        assert parse_time_to_ms(row["totalTime"]) == 50625514

    def test_row_times_none_for_dnf(self):
        rows = _SAMPLE_CLASSIFICATION["rows"]
        dnf_row = rows[2]
        assert parse_time_to_ms(dnf_row["bestTime"]) is None
        assert parse_time_to_ms(dnf_row["totalTime"]) is None

    def test_row_fields_present(self):
        row = _SAMPLE_CLASSIFICATION["rows"][0]
        assert row["position"] == 1
        assert row["startNumber"] == "42"
        assert row["numberOfLaps"] == 250
        assert row["resultClass"] == "B"


class TestIntegration:
    def test_upsert_result_updates_on_conflict(self):
        conn = _make_db()
        track_id = dbmod.upsert_track(conn, "Test Track", "City", "CA")
        event_id = dbmod.upsert_event(conn, 1, track_id, "Test Event", "2023-01-01", None, None)
        team_id = dbmod.upsert_team(conn, "Test Team", None, None)
        entry_id = dbmod.upsert_entry(conn, event_id, team_id, 1, None, None, None, None)

        dbmod.upsert_result(conn, entry_id, 5, 2, 100, None, None)
        dbmod.upsert_result(conn, entry_id, None, None, None, 120930, 50625514)

        row = conn.execute("SELECT * FROM results WHERE entry_id = ?", (entry_id,)).fetchone()
        assert row["finish_position"] == 5
        assert row["laps_completed"] == 100
        assert row["best_lap_ms"] == 120930
        assert row["total_time_ms"] == 50625514

    def test_speedhive_event_ids_in_classification(self):
        rows = _SAMPLE_CLASSIFICATION["rows"]
        car_numbers = [r["startNumber"] for r in rows]
        assert "42" in car_numbers
        assert "7" in car_numbers
        assert "99" in car_numbers
