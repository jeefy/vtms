# ruff: noqa: E501
from __future__ import annotations

import io
import sqlite3

import xlwt

from lemons_db import db as dbmod
from lemons_db.scraper.forum import (
    is_entry_list_topic,
    match_forum_to_event,
    parse_car_type,
    parse_entry_list_post,
    parse_excel_entries,
    parse_forum_topics,
)

_FORUM_LISTING_HTML = """
<!DOCTYPE html>
<html>
<body>
<div id="topic43012" class="main-item even normal">
  <span class="icon normal"></span>
  <div class="item-subject">
    <h3 class="hn"><span class="item-num">1</span> <a href="https://forums.24hoursoflemons.com/viewtopic.php?id=43012">Sears Pointless &#x27;26 @ Sonoma Raceway - Entry List &amp; More</a></h3>
    <p><span class="item-starter">by <cite>therood</cite></span></p>
  </div>
  <ul class="item-info"></ul>
</div>
<div id="topic42000" class="main-item odd normal">
  <span class="icon normal"></span>
  <div class="item-subject">
    <h3 class="hn"><span class="item-num">2</span> <a href="https://forums.24hoursoflemons.com/viewtopic.php?id=42000">Barber - Weather Discussion</a></h3>
    <p><span class="item-starter">by <cite>driver42</cite></span></p>
  </div>
  <ul class="item-info"></ul>
</div>
<div id="topic41500" class="main-item even normal">
  <span class="icon normal"></span>
  <div class="item-subject">
    <h3 class="hn"><span class="item-num">3</span> <a href="https://forums.24hoursoflemons.com/viewtopic.php?id=41500">Road Atlanta '25 @ Michelin Raceway Road Atlanta - Entry List</a></h3>
    <p><span class="item-starter">by <cite>mod</cite></span></p>
  </div>
  <ul class="item-info"></ul>
</div>
</body>
</html>
"""

_TOPIC_WITH_EXCEL_HTML = """
<!DOCTYPE html>
<html>
<body>
<div class="post odd firstpost lastpost topicpost">
  <div id="p359307" class="posthead">
    <h3 class="hn post-ident">
      <span class="post-link"><a class="permalink" href="https://forums.24hoursoflemons.com/viewtopic.php?id=43012#p359307">2026-03-16 01:56 PM</a></span>
    </h3>
  </div>
  <div class="postbody">
    <div class="post-entry">
      <div class="entry-content">
        <p>(Excel version <a href="https://24hoursoflemons.com/wp-content/uploads/2026/03/Entry_List_Sonoma1_Blank.xls">here</a>)</p>
        <p><span class="postimg"><img src="https://24hoursoflemons.com/wp-content/uploads/2026/03/Entry_List_Sonoma1_Blank.jpg" alt="entry list" /></span></p>
      </div>
    </div>
  </div>
</div>
</body>
</html>
"""

_TOPIC_NO_EXCEL_HTML = """
<!DOCTYPE html>
<html>
<body>
<div class="post odd firstpost lastpost topicpost">
  <div id="p100000" class="posthead">
    <h3 class="hn post-ident">
      <span class="post-link"><a class="permalink" href="#">2025-10-01 10:00 AM</a></span>
    </h3>
  </div>
  <div class="postbody">
    <div class="post-entry">
      <div class="entry-content">
        <p>Entry list coming soon!</p>
        <p><span class="postimg"><img src="https://24hoursoflemons.com/uploads/placeholder.jpg" alt="placeholder" /></span></p>
      </div>
    </div>
  </div>
</div>
</body>
</html>
"""

_TOPIC_NO_FIRSTPOST_HTML = """
<!DOCTYPE html>
<html>
<body>
<div class="post odd topicpost">
  <div class="postbody">
    <div class="post-entry">
      <div class="entry-content">
        <p>Some content</p>
      </div>
    </div>
  </div>
</div>
</body>
</html>
"""


def _make_db() -> sqlite3.Connection:
    conn = sqlite3.connect(":memory:", check_same_thread=False)
    conn.execute("PRAGMA foreign_keys=ON")
    conn.row_factory = sqlite3.Row
    dbmod.migrate(conn)
    return conn


def _make_xls_bytes(
    header: str,
    col_headers: list[str],
    left_rows: list[list[object]],
    right_rows: list[list[object]] | None = None,
) -> bytes:
    wb = xlwt.Workbook()
    ws = wb.add_sheet("Sheet1")

    ws.write(0, 0, header)

    gap = len(col_headers) + 1
    for i, h in enumerate(col_headers):
        ws.write(1, i, h)
        if right_rows is not None:
            ws.write(1, gap + i, h)

    for row_idx, row_data in enumerate(left_rows):
        for col_idx, val in enumerate(row_data):
            ws.write(2 + row_idx, col_idx, val)

    if right_rows is not None:
        for row_idx, row_data in enumerate(right_rows):
            for col_idx, val in enumerate(row_data):
                ws.write(2 + row_idx, gap + col_idx, val)

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


class TestParseForumTopics:
    def test_parses_three_topics(self):
        topics = parse_forum_topics(_FORUM_LISTING_HTML)
        assert len(topics) == 3

    def test_first_topic_id(self):
        topics = parse_forum_topics(_FORUM_LISTING_HTML)
        assert topics[0]["topic_id"] == 43012

    def test_second_topic_id(self):
        topics = parse_forum_topics(_FORUM_LISTING_HTML)
        assert topics[1]["topic_id"] == 42000

    def test_third_topic_id(self):
        topics = parse_forum_topics(_FORUM_LISTING_HTML)
        assert topics[2]["topic_id"] == 41500

    def test_first_topic_title(self):
        topics = parse_forum_topics(_FORUM_LISTING_HTML)
        assert "Entry List" in topics[0]["title"]

    def test_second_topic_title_weather(self):
        topics = parse_forum_topics(_FORUM_LISTING_HTML)
        assert "Weather" in topics[1]["title"]

    def test_url_contains_viewtopic(self):
        topics = parse_forum_topics(_FORUM_LISTING_HTML)
        assert "viewtopic.php" in topics[0]["url"]

    def test_empty_html_returns_empty_list(self):
        topics = parse_forum_topics("<html><body></body></html>")
        assert topics == []

    def test_url_is_absolute(self):
        topics = parse_forum_topics(_FORUM_LISTING_HTML)
        assert topics[0]["url"].startswith("http")


class TestIsEntryListTopic:
    def test_returns_true_for_entry_list_and_tech_times(self):
        assert is_entry_list_topic("Barber '25 @ Barber Motorsports Park - Entry List & Tech Times")

    def test_returns_true_for_entry_list_alone(self):
        assert is_entry_list_topic("Road Atlanta '25 - Entry List")

    def test_returns_false_for_weather_topic(self):
        assert not is_entry_list_topic("Barber - Weather Discussion")

    def test_returns_false_for_general_topic(self):
        assert not is_entry_list_topic("Meet up at the track")

    def test_case_insensitive_upper(self):
        assert is_entry_list_topic("Event - ENTRY LIST")

    def test_case_insensitive_lower(self):
        assert is_entry_list_topic("Event - entry list")

    def test_returns_true_for_entry_list_mid_title(self):
        assert is_entry_list_topic("Something entry list something else")


class TestParseEntryListPost:
    def test_extracts_excel_url(self):
        result = parse_entry_list_post(_TOPIC_WITH_EXCEL_HTML)
        assert result is not None
        assert (
            result["excel_url"]
            == "https://24hoursoflemons.com/wp-content/uploads/2026/03/Entry_List_Sonoma1_Blank.xls"
        )

    def test_extracts_image_url(self):
        result = parse_entry_list_post(_TOPIC_WITH_EXCEL_HTML)
        assert result is not None
        assert (
            result["image_url"]
            == "https://24hoursoflemons.com/wp-content/uploads/2026/03/Entry_List_Sonoma1_Blank.jpg"
        )

    def test_extracts_post_date(self):
        result = parse_entry_list_post(_TOPIC_WITH_EXCEL_HTML)
        assert result is not None
        assert result["post_date"] == "2026-03-16 01:56 PM"

    def test_no_excel_url_returns_none(self):
        result = parse_entry_list_post(_TOPIC_NO_EXCEL_HTML)
        assert result is not None
        assert result["excel_url"] is None

    def test_no_excel_image_still_extracted(self):
        result = parse_entry_list_post(_TOPIC_NO_EXCEL_HTML)
        assert result is not None
        assert result["image_url"] is not None

    def test_no_firstpost_returns_none(self):
        result = parse_entry_list_post(_TOPIC_NO_FIRSTPOST_HTML)
        assert result is None

    def test_empty_html_returns_none(self):
        result = parse_entry_list_post("<html><body></body></html>")
        assert result is None


class TestParseCarType:
    def test_standard_format(self):
        assert parse_car_type("2002/BMW/540") == (2002, "BMW", "540")

    def test_hyphenated_make(self):
        assert parse_car_type("1988/Mercedes-Benz/300E") == (1988, "Mercedes-Benz", "300E")

    def test_model_with_spaces(self):
        assert parse_car_type("1993/Eagle/Summit Wagon") == (1993, "Eagle", "Summit Wagon")

    def test_empty_string(self):
        assert parse_car_type("") == (None, None, None)

    def test_no_year(self):
        year, make, model = parse_car_type("BMW/325")
        assert year is None
        assert make == "BMW"
        assert model == "325"

    def test_year_only(self):
        year, make, model = parse_car_type("2005")
        assert year is None
        assert make is None
        assert model is None

    def test_whitespace_only(self):
        assert parse_car_type("   ") == (None, None, None)

    def test_year_make_no_model(self):
        year, make, model = parse_car_type("1999/Honda")
        assert year == 1999
        assert make == "Honda"
        assert model is None


class TestParseExcelEntries:
    def test_parses_entries_from_left_table(self):
        headers = ["#", "Team Name", "Car Type", "City", "State", "Notes"]
        left = [
            [1, "Team Rusty", "2001/Honda/Civic", "Austin", "TX", ""],
            [2, "Speed Demons", "1998/Ford/Mustang", "Atlanta", "GA", ""],
        ]
        xls = _make_xls_bytes("ENTRY LIST: 2025 Race @ Road Atlanta", headers, left)
        _header_text, entries = parse_excel_entries(xls)
        assert len(entries) == 2
        assert entries[0]["team_name"] == "Team Rusty"
        assert entries[1]["team_name"] == "Speed Demons"

    def test_parses_header_text(self):
        headers = ["#", "Team Name", "Car Type", "City", "State", "Notes"]
        left = [[1, "Team A", "2000/BMW/325", "City", "ST", ""]]
        xls = _make_xls_bytes("ENTRY LIST: 2025 Test Race @ Sonoma", headers, left)
        header_text, _entries = parse_excel_entries(xls)
        assert header_text is not None
        assert "ENTRY LIST" in header_text or "@" in header_text

    def test_car_number_parsed_as_int(self):
        headers = ["#", "Team Name", "Car Type", "City", "State", "Notes"]
        left = [[42, "Team 42", "2003/Chevy/Cavalier", "Detroit", "MI", ""]]
        xls = _make_xls_bytes("ENTRY LIST: Race", headers, left)
        _, entries = parse_excel_entries(xls)
        assert entries[0]["car_number"] == 42

    def test_skips_empty_team_name_rows(self):
        headers = ["#", "Team Name", "Car Type", "City", "State", "Notes"]
        left = [
            [1, "Real Team", "1999/Toyota/Corolla", "City", "CA", ""],
            [2, "", "", "", "", ""],
        ]
        xls = _make_xls_bytes("ENTRY LIST: Race", headers, left)
        _, entries = parse_excel_entries(xls)
        assert len(entries) == 1
        assert entries[0]["team_name"] == "Real Team"

    def test_parses_both_tables(self):
        headers = ["#", "Team Name", "Car Type", "City", "State", "Notes"]
        left = [[1, "Left Team", "2002/VW/Golf", "Portland", "OR", ""]]
        right = [[2, "Right Team", "1996/Saturn/SL", "Denver", "CO", ""]]
        xls = _make_xls_bytes("ENTRY LIST: Race @ Track", headers, left, right)
        _, entries = parse_excel_entries(xls)
        names = [e["team_name"] for e in entries]
        assert "Left Team" in names
        assert "Right Team" in names

    def test_empty_bytes_returns_no_entries(self):
        _header_text, entries = parse_excel_entries(b"not valid xls content at all")
        assert entries == []

    def test_city_state_extracted(self):
        headers = ["#", "Team Name", "Car Type", "City", "State", "Notes"]
        left = [[5, "Geo Team", "1992/Geo/Metro", "Nashville", "TN", ""]]
        xls = _make_xls_bytes("ENTRY LIST: Race", headers, left)
        _, entries = parse_excel_entries(xls)
        assert entries[0]["city"] == "Nashville"
        assert entries[0]["state"] == "TN"


class TestMatchForumToEvent:
    def _seed_db(self, conn: sqlite3.Connection) -> dict:
        track_id = dbmod.upsert_track(conn, "Road Atlanta", "Braselton", "GA")
        track_id2 = dbmod.upsert_track(conn, "Sonoma Raceway", "Sonoma", "CA")
        event_id = dbmod.upsert_event(
            conn, 101, track_id, "Scrotium 500 2025", "2025-12-13", None, None
        )
        event_id2 = dbmod.upsert_event(
            conn, 102, track_id2, "Sears Pointless 2026", "2026-03-15", None, None
        )
        return {"event_id": event_id, "event_id2": event_id2}

    def test_matches_by_track_name(self):
        conn = _make_db()
        ids = self._seed_db(conn)
        result = match_forum_to_event(
            conn,
            "Scrotium 500 @ Road Atlanta - Entry List",
            "2025-12-01 10:00 AM",
        )
        assert result == ids["event_id"]

    def test_matches_sonoma_raceway(self):
        conn = _make_db()
        ids = self._seed_db(conn)
        result = match_forum_to_event(
            conn,
            "Sears Pointless '26 @ Sonoma Raceway - Entry List",
            "2026-03-16 01:56 PM",
        )
        assert result == ids["event_id2"]

    def test_returns_none_for_unknown_track(self):
        conn = _make_db()
        self._seed_db(conn)
        result = match_forum_to_event(
            conn,
            "Something @ Unknown Galaxy Speedway - Entry List",
            "2025-01-01 09:00 AM",
        )
        assert result is None

    def test_returns_none_when_no_at_separator(self):
        conn = _make_db()
        self._seed_db(conn)
        result = match_forum_to_event(
            conn, "Road Atlanta Entry List No Separator", "2025-12-01 10:00 AM"
        )
        assert result is None

    def test_no_post_date_still_matches(self):
        conn = _make_db()
        ids = self._seed_db(conn)
        result = match_forum_to_event(conn, "Race @ Road Atlanta - Entry List", None)
        assert result == ids["event_id"]
