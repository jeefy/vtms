"""SpeedHive JSON API client for fetching Lemons lap timing data."""

from __future__ import annotations

import asyncio
import logging
import sqlite3

import httpx

logger = logging.getLogger(__name__)

SPEEDHIVE_API_BASE = "https://eventresults-api.speedhive.com/api/v0.2.3/eventresults"
LEMONS_ORG_ID = 145414

_TIMEOUT = 30.0
_RATE_DELAY = 1.0
_MAX_RETRIES = 3


class SpeedHiveClient:
    """Async HTTP client for the SpeedHive eventresults JSON API."""

    def __init__(self) -> None:
        self._client = httpx.AsyncClient(
            headers={
                "Accept": "application/json",
                "Origin": "https://sporthive.com",
                "User-Agent": "LemonsDB/0.1 (+https://github.com/jeefy/vtms)",
            },
            timeout=_TIMEOUT,
            follow_redirects=True,
        )
        self._last_request: float = 0.0

    async def _wait_rate_limit(self) -> None:
        now = asyncio.get_event_loop().time()
        elapsed = now - self._last_request
        if elapsed < _RATE_DELAY:
            await asyncio.sleep(_RATE_DELAY - elapsed)
        self._last_request = asyncio.get_event_loop().time()

    async def get_json(self, url: str) -> object:
        """Fetch a URL and return parsed JSON, with rate limiting and retries."""
        await self._wait_rate_limit()
        backoff = 1.0
        for attempt in range(_MAX_RETRIES + 1):
            try:
                response = await self._client.get(url)
                if response.status_code in (429, 500, 502, 503, 504) and attempt < _MAX_RETRIES:
                    logger.warning(
                        "HTTP %s for %s, retrying in %.1fs",
                        response.status_code,
                        url,
                        backoff,
                    )
                    await asyncio.sleep(backoff)
                    backoff *= 2
                    continue
                response.raise_for_status()
                return response.json()
            except httpx.HTTPStatusError:
                if attempt >= _MAX_RETRIES:
                    raise
                await asyncio.sleep(backoff)
                backoff *= 2
        msg = f"Failed to fetch {url} after {_MAX_RETRIES} retries"
        raise RuntimeError(msg)

    async def aclose(self) -> None:
        await self._client.aclose()

    async def __aenter__(self) -> SpeedHiveClient:
        return self

    async def __aexit__(self, *_: object) -> None:
        await self.aclose()


async def fetch_org_events(
    client: SpeedHiveClient,
    org_id: int = LEMONS_ORG_ID,
    limit: int = 100,
    offset: int = 0,
) -> list[dict]:  # type: ignore[type-arg]
    """Fetch all events for a SpeedHive organisation, paginating automatically."""
    all_events: list[dict] = []  # type: ignore[type-arg]
    current_offset = offset
    while True:
        url = (
            f"{SPEEDHIVE_API_BASE}/organizations/{org_id}/events"
            f"?limit={limit}&offset={current_offset}"
        )
        data = await client.get_json(url)
        if not isinstance(data, list):
            break
        if not data:
            break
        all_events.extend(data)
        if len(data) < limit:
            break
        current_offset += limit
    return all_events


async def fetch_event_sessions(client: SpeedHiveClient, event_id: int) -> list[dict]:  # type: ignore[type-arg]
    """Fetch all sessions for a SpeedHive event, flattening from groups."""
    url = f"{SPEEDHIVE_API_BASE}/events/{event_id}/sessions"
    data = await client.get_json(url)
    if not isinstance(data, dict):
        return []

    sessions: list[dict] = []  # type: ignore[type-arg]

    # Top-level sessions list
    top_sessions = data.get("sessions") or []
    if isinstance(top_sessions, list):
        sessions.extend(top_sessions)

    # Sessions nested inside groups
    groups = data.get("groups") or []
    if isinstance(groups, list):
        for group in groups:
            if not isinstance(group, dict):
                continue
            group_sessions = group.get("sessions") or []
            if isinstance(group_sessions, list):
                sessions.extend(group_sessions)

    return sessions


async def fetch_classification(client: SpeedHiveClient, session_id: int) -> dict:  # type: ignore[type-arg]
    """Fetch the race classification for a SpeedHive session."""
    url = f"{SPEEDHIVE_API_BASE}/sessions/{session_id}/classification"
    data = await client.get_json(url)
    if not isinstance(data, dict):
        return {}
    return data


def parse_time_to_ms(time_str: str | None) -> int | None:
    """Parse a SpeedHive time string to milliseconds.

    Handles formats:
    - "SS.mmm"           → e.g. "45.123"   →  45123
    - "MM:SS.mmm"        → e.g. "02:00.930" → 120930
    - "HH:MM:SS.mmm"     → e.g. "14:03:45.514" → 50625514
    Returns None if the input is None, empty, or unparseable.
    """
    if not time_str:
        return None

    time_str = time_str.strip()
    if not time_str:
        return None

    try:
        parts = time_str.split(":")
        # Last part is always "SS.mmm" or "SS"
        last = parts[-1]
        if "." in last:
            sec_str, ms_str = last.split(".", 1)
            seconds = int(sec_str)
            # Normalise milliseconds to exactly 3 digits
            ms_str = ms_str.ljust(3, "0")[:3]
            milliseconds = int(ms_str)
        else:
            seconds = int(last)
            milliseconds = 0

        total_ms = seconds * 1000 + milliseconds

        if len(parts) >= 2:
            minutes = int(parts[-2])
            total_ms += minutes * 60 * 1000

        if len(parts) >= 3:
            hours = int(parts[-3])
            total_ms += hours * 3600 * 1000

        return total_ms
    except (ValueError, IndexError):
        return None


def format_lap_time(ms: int | None) -> str:
    """Format milliseconds as M:SS.mmm (for best lap display)."""
    if ms is None:
        return "—"
    total_seconds, rem_ms = divmod(ms, 1000)
    minutes, seconds = divmod(total_seconds, 60)
    return f"{minutes}:{seconds:02d}.{rem_ms:03d}"


def format_total_time(ms: int | None) -> str:
    """Format milliseconds as H:MM:SS (for total time display)."""
    if ms is None:
        return "—"
    total_seconds = ms // 1000
    hours, rem = divmod(total_seconds, 3600)
    minutes, seconds = divmod(rem, 60)
    return f"{hours}:{minutes:02d}:{seconds:02d}"


def match_speedhive_events(
    conn: sqlite3.Connection,
    sh_events: list[dict],  # type: ignore[type-arg]
) -> list[tuple[dict, int]]:  # type: ignore[type-arg]
    """Match SpeedHive events to DB events by date and track name.

    Returns a list of (speedhive_event, db_event_id) pairs.
    Matches on:
    - Date: SpeedHive startDate within 1 day of DB event date
    - Track name: fuzzy substring match (e.g. "Sonoma" in "Sonoma Raceway")
    """
    # Fetch all DB events with track info once
    db_events = conn.execute(
        """
        SELECT e.id, e.date, t.name AS track_name
        FROM events e
        LEFT JOIN tracks t ON e.track_id = t.id
        WHERE e.date IS NOT NULL
        """
    ).fetchall()

    matches: list[tuple[dict, int]] = []

    for sh_event in sh_events:
        start_date = sh_event.get("startDate", "")
        if not start_date:
            continue
        # SpeedHive dates may be ISO 8601: "2023-05-20T00:00:00Z"
        sh_date = start_date[:10]  # "YYYY-MM-DD"

        sh_location = ""
        loc = sh_event.get("location")
        if isinstance(loc, dict):
            sh_location = loc.get("name", "") or ""

        best_match_id: int | None = None
        best_score = 0

        for db_event in db_events:
            db_date: str = db_event["date"] or ""
            db_track: str = db_event["track_name"] or ""

            # Date score: exact match = 2, within 1 day = 1, else 0
            date_score = _date_proximity_score(sh_date, db_date)
            if date_score == 0:
                continue

            # Track name similarity score
            track_score = _track_name_score(sh_location, db_track)

            total_score = date_score + track_score
            if total_score > best_score:
                best_score = total_score
                best_match_id = int(db_event["id"])

        if best_match_id is not None:
            matches.append((sh_event, best_match_id))

    return matches


def _date_proximity_score(sh_date: str, db_date: str) -> int:
    """Return 2 for exact date match, 1 for ±1 day, 0 otherwise."""
    if not sh_date or not db_date:
        return 0
    if sh_date == db_date:
        return 2
    try:
        from datetime import date

        d1 = date.fromisoformat(sh_date)
        d2 = date.fromisoformat(db_date[:10])
        if abs((d1 - d2).days) <= 1:
            return 1
    except ValueError:
        pass
    return 0


def _track_name_score(sh_location: str, db_track: str) -> int:
    """Return a simple fuzzy score for track name matching."""
    if not sh_location or not db_track:
        return 0
    sh_lower = sh_location.lower()
    db_lower = db_track.lower()
    if sh_lower == db_lower:
        return 2
    if db_lower in sh_lower or sh_lower in db_lower:
        return 1
    # Check first word of each
    sh_first = sh_lower.split()[0] if sh_lower.split() else ""
    db_first = db_lower.split()[0] if db_lower.split() else ""
    if sh_first and db_first and sh_first == db_first:
        return 1
    return 0
