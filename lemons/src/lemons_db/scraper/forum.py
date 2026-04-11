from __future__ import annotations

import logging
import re
import sqlite3

import xlrd
from bs4 import BeautifulSoup

from lemons_db.scraper.client import LemonsClient

logger = logging.getLogger(__name__)

_FORUM_BASE_URL = "https://forums.24hoursoflemons.com"
_FORUM_URL = "{base}/viewforum.php?id=7&p={page}"
_DEFAULT_MAX_PAGES = 148


def parse_forum_topics(html: str) -> list[dict]:
    """Parse a forum listing page HTML and return list of topic dicts.

    Each dict has: topic_id (int), title (str), url (str).
    """
    soup = BeautifulSoup(html, "lxml")
    topics: list[dict] = []

    for item in soup.select("div.main-item"):
        link = item.select_one("h3.hn a[href*='viewtopic.php']")
        if not link:
            continue

        href = link.get("href", "")
        title = link.get_text(strip=True)

        id_match = re.search(r"[?&]id=(\d+)", href)
        if not id_match:
            continue

        topic_id = int(id_match.group(1))
        url = href if href.startswith("http") else _FORUM_BASE_URL + "/" + href.lstrip("/")

        topics.append({"topic_id": topic_id, "title": title, "url": url})

    return topics


def is_entry_list_topic(title: str) -> bool:
    """Return True if topic title contains 'Entry List' (case-insensitive)."""
    return "entry list" in title.lower()


def parse_entry_list_post(html: str) -> dict | None:
    """Parse a topic page HTML and extract data from the first post.

    Returns dict with: excel_url (str|None), image_url (str|None), post_date (str|None).
    """
    soup = BeautifulSoup(html, "lxml")

    # Find first post — has class 'firstpost'
    first_post = soup.select_one("div.post.firstpost")
    if not first_post:
        return None

    excel_url: str | None = None
    image_url: str | None = None
    post_date: str | None = None

    # Extract post date from span.post-link > a
    post_link = first_post.select_one("span.post-link a")
    if post_link:
        post_date = post_link.get_text(strip=True) or None

    # Extract content from div.entry-content
    content_div = first_post.select_one("div.entry-content")
    if content_div:
        # Find Excel URL: links ending in .xls or .xlsx
        for a_tag in content_div.find_all("a", href=True):
            href = a_tag["href"]
            if href.lower().endswith(".xls") or href.lower().endswith(".xlsx"):
                excel_url = href
                break

        # Find image URL inside span.postimg
        postimg = content_div.select_one("span.postimg img")
        if postimg:
            image_url = postimg.get("src") or None

    return {
        "excel_url": excel_url,
        "image_url": image_url,
        "post_date": post_date,
    }


def parse_car_type(car_type: str) -> tuple[int | None, str | None, str | None]:
    """Parse Excel 'Car Type' format 'YEAR/Make/Model'.

    Returns (year, make, model) tuple.
    Handles: empty string, missing parts, non-numeric year.
    Model can contain slashes — split on first '/' for year, second for make, rest is model.
    """
    if not car_type or not car_type.strip():
        return (None, None, None)

    # Split on '/' — max 2 splits to handle model containing slashes
    parts = car_type.split("/", 2)

    if len(parts) < 2:
        return (None, None, None)

    year_str = parts[0].strip()
    make_str = parts[1].strip() if len(parts) > 1 else None
    model_str = parts[2].strip() if len(parts) > 2 else None

    # Try to parse year as int
    year: int | None = None
    try:
        year = int(year_str)
    except (ValueError, TypeError):
        # year_str is not numeric — treat it as make, shift everything
        if year_str:
            make_str = year_str
            model_str = parts[1].strip() if len(parts) > 1 else None
        year = None

    return (year, make_str or None, model_str or None)


def parse_excel_entries(data: bytes) -> tuple[str | None, list[dict]]:
    """Parse a .xls file and return (header_text, list_of_entry_dicts).

    The spreadsheet has TWO side-by-side tables (left and right halves).
    Each half has columns: #, Team Name, Car Type, City, State, Notes.
    """
    try:
        book = xlrd.open_workbook(file_contents=data)
    except Exception as exc:
        logger.warning("Failed to open Excel file: %s", exc)
        return (None, [])

    if book.nsheets == 0:
        return (None, [])

    sheet = book.sheets()[0]
    header_text: str | None = None
    entries: list[dict] = []

    if sheet.nrows == 0:
        return (None, [])

    # Find the header text in the first 2 rows (merged/large cell with event info)
    for row_idx in range(min(3, sheet.nrows)):
        for col_idx in range(sheet.ncols):
            cell = sheet.cell(row_idx, col_idx)
            val = _cell_str(cell)
            if val and ("entry list" in val.lower() or "@" in val):
                header_text = val
                break
        if header_text:
            break

    # Find the column header row — look for row containing "Team Name"
    col_header_row: int | None = None
    left_cols: dict[str, int] = {}
    right_cols: dict[str, int] = {}

    for row_idx in range(min(5, sheet.nrows)):
        row_vals = [_cell_str(sheet.cell(row_idx, c)) for c in range(sheet.ncols)]
        # Check if this row has column headers
        lower_vals = [v.lower() for v in row_vals]
        if "team name" in lower_vals:
            col_header_row = row_idx
            # Find left-half columns (first occurrence)
            for i, v in enumerate(lower_vals):
                if v == "#" and "#" not in left_cols:
                    left_cols["#"] = i
                elif v == "team name" and "team name" not in left_cols:
                    left_cols["team name"] = i
                elif v == "car type" and "car type" not in left_cols:
                    left_cols["car type"] = i
                elif v == "city" and "city" not in left_cols:
                    left_cols["city"] = i
                elif v == "state" and "state" not in left_cols:
                    left_cols["state"] = i

            # Find right-half columns (second occurrence, after the left half team name col)
            left_team_col = left_cols.get("team name", -1)
            for i, v in enumerate(lower_vals):
                if i <= left_team_col:
                    continue
                if v == "#" and "#" not in right_cols:
                    right_cols["#"] = i
                elif v == "team name" and "team name" not in right_cols:
                    right_cols["team name"] = i
                elif v == "car type" and "car type" not in right_cols:
                    right_cols["car type"] = i
                elif v == "city" and "city" not in right_cols:
                    right_cols["city"] = i
                elif v == "state" and "state" not in right_cols:
                    right_cols["state"] = i
            break

    if col_header_row is None:
        return (header_text, [])

    # Parse data rows from both halves
    data_start = col_header_row + 1
    for row_idx in range(data_start, sheet.nrows):
        for cols_map in (left_cols, right_cols):
            if "team name" not in cols_map:
                continue
            team_name_col = cols_map["team name"]
            team_name = _cell_str(sheet.cell(row_idx, team_name_col))
            if not team_name:
                continue

            car_number: int | None = None
            if "#" in cols_map:
                num_val = _cell_str(sheet.cell(row_idx, cols_map["#"]))
                if num_val:
                    try:
                        car_number = int(float(num_val))
                    except (ValueError, TypeError):
                        car_number = None

            car_type = (
                _cell_str(sheet.cell(row_idx, cols_map["car type"]))
                if "car type" in cols_map
                else ""
            )
            city = _cell_str(sheet.cell(row_idx, cols_map["city"])) if "city" in cols_map else None
            state = (
                _cell_str(sheet.cell(row_idx, cols_map["state"])) if "state" in cols_map else None
            )

            entries.append(
                {
                    "car_number": car_number,
                    "team_name": team_name,
                    "car_type": car_type,
                    "city": city or None,
                    "state": state or None,
                }
            )

    return (header_text, entries)


def _cell_str(cell: xlrd.sheet.Cell) -> str:
    """Convert an xlrd cell to a stripped string."""
    if cell.ctype == xlrd.XL_CELL_EMPTY:
        return ""
    if cell.ctype == xlrd.XL_CELL_NUMBER:
        # Format numbers: if integer, return as int string
        val = cell.value
        if val == int(val):
            return str(int(val))
        return str(val)
    return str(cell.value).strip()


def match_forum_to_event(
    conn: sqlite3.Connection,
    title: str,
    post_date: str | None,
) -> int | None:
    """Match a forum topic title to an event in the DB.

    Extracts track name from title pattern: '... @ {TRACK} - Entry List...'
    Finds events whose track name matches and whose date is within 30 days of post_date.
    Returns event_id or None.
    """
    # Extract track name: text between "@" and "-" (or end)
    at_match = re.search(r"@\s*(.+?)(?:\s*[-]|$)", title)
    if not at_match:
        logger.debug("No '@' track separator found in title: %s", title)
        return None

    track_fragment = at_match.group(1).strip()
    if not track_fragment:
        return None

    # Parse post_date to determine date window
    event_date_filter = ""
    date_params: list[object] = []
    if post_date:
        # post_date format: "2026-03-16 01:56 PM"
        date_match = re.match(r"(\d{4}-\d{2}-\d{2})", post_date)
        if date_match:
            post_date_iso = date_match.group(1)
            event_date_filter = (
                " AND date(e.date) BETWEEN date(?, '-30 days') AND date(?, '+30 days')"
            )
            date_params = [post_date_iso, post_date_iso]

    rows = conn.execute(
        f"""
        SELECT e.id FROM events e
        JOIN tracks t ON t.id = e.track_id
        WHERE (
            lower(t.name) LIKE lower('%' || ? || '%')
            OR lower(?) LIKE lower('%' || t.name || '%')
        )
        {event_date_filter}
        ORDER BY e.date DESC
        LIMIT 1
        """,
        [track_fragment, track_fragment, *date_params],
    ).fetchone()

    if rows:
        return int(rows["id"])
    return None


async def scrape_forum_entry_lists(
    client: LemonsClient,
    conn: sqlite3.Connection,
    max_pages: int | None = None,
) -> int:
    """Crawl forum pages, find entry list topics, download and parse Excel files.

    Returns count of entries upserted.
    """
    from lemons_db import db as dbmod

    limit = max_pages if max_pages is not None else _DEFAULT_MAX_PAGES
    total_upserted = 0

    for page in range(1, limit + 1):
        url = _FORUM_URL.format(base=_FORUM_BASE_URL, page=page)
        logger.info("Scraping forum page %d/%d: %s", page, limit, url)

        try:
            html = await client.get(url)
        except Exception as exc:
            logger.warning("Failed to fetch forum page %d: %s", page, exc)
            break

        topics = parse_forum_topics(html)
        if not topics:
            logger.info("No topics found on page %d, stopping", page)
            break

        entry_list_topics = [t for t in topics if is_entry_list_topic(t["title"])]
        logger.info(
            "Page %d: %d topics, %d entry lists",
            page,
            len(topics),
            len(entry_list_topics),
        )

        for topic in entry_list_topics:
            logger.info("Processing topic: %s", topic["title"])
            try:
                topic_html = await client.get(topic["url"])
            except Exception as exc:
                logger.warning("Failed to fetch topic %d: %s", topic["topic_id"], exc)
                continue

            post_info = parse_entry_list_post(topic_html)
            if not post_info:
                logger.warning("No first post found in topic %d", topic["topic_id"])
                continue

            excel_url = post_info.get("excel_url")
            if not excel_url:
                logger.warning("No Excel URL in topic %d: %s", topic["topic_id"], topic["title"])
                continue

            event_id = match_forum_to_event(conn, topic["title"], post_info.get("post_date"))
            if event_id is None:
                logger.warning(
                    "No DB event match for topic: %s (date: %s)",
                    topic["title"],
                    post_info.get("post_date"),
                )
                continue

            logger.info("Downloading Excel: %s", excel_url)
            try:
                xls_data = await client.get_bytes(excel_url)
            except Exception as exc:
                logger.warning("Failed to download Excel %s: %s", excel_url, exc)
                continue

            _header, entries = parse_excel_entries(xls_data)
            logger.info(
                "Topic %d → event %d: parsed %d entries",
                topic["topic_id"],
                event_id,
                len(entries),
            )

            for entry in entries:
                team_name = entry["team_name"]
                city = entry.get("city")
                state = entry.get("state")
                car_number = entry.get("car_number")
                car_type_str = entry.get("car_type", "")

                team_id = dbmod.upsert_team(conn, team_name, city, state)

                year, make, model = parse_car_type(car_type_str)

                dbmod.upsert_entry(
                    conn,
                    event_id=event_id,
                    team_id=team_id,
                    car_number=car_number,
                    car_make=make,
                    car_model=model,
                    car_year=year,
                    car_class=None,
                )
                total_upserted += 1

    logger.info("Forum scrape complete: %d entries upserted", total_upserted)
    return total_upserted
