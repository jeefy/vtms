from __future__ import annotations

import datetime
import re

from bs4 import BeautifulSoup

from lemons_db.models import EventInfo
from lemons_db.scraper.client import LemonsClient

_BASE_URL = "https://24hoursoflemons.com"
_LIST_URL = "{base}/_list_results/?q_year={year}"
_FIRST_YEAR = 2011


def parse_event_list(html: str) -> list[EventInfo]:
    soup = BeautifulSoup(html, "lxml")
    events: list[EventInfo] = []

    for container in soup.select("div.container.mb-20.d-none.d-md-flex"):
        cols = container.select("div.col-sm")
        if len(cols) < 4:
            continue

        location = cols[0].get_text(strip=True)
        date_text = cols[1].get_text(strip=True)
        name = cols[2].get_text(strip=True)

        link_tag = cols[3].find("a", href=True)
        if not link_tag:
            continue
        href = link_tag["href"]
        results_url = href if href.startswith("http") else _BASE_URL + href

        source_id_match = re.search(r"id=(\d+)", results_url)
        if not source_id_match:
            continue
        source_id = int(source_id_match.group(1))

        iso_date = _parse_date(date_text)

        events.append(
            EventInfo(
                source_id=source_id,
                name=name,
                date=iso_date,
                location=location,
                results_url=results_url,
            )
        )

    return events


def _parse_date(date_text: str) -> str:
    match = re.search(
        r"(\w{3})\s+(\d{1,2})\s*-\s*(?:\w{3}\s+)?\d{1,2},\s*(\d{4})",
        date_text,
    )
    if match:
        month_str, day_str, year_str = match.group(1), match.group(2), match.group(3)
        try:
            dt = datetime.datetime.strptime(f"{month_str} {day_str} {year_str}", "%b %d %Y")
            return dt.date().isoformat()
        except ValueError:
            pass
    return date_text


async def scrape_events(client: LemonsClient, years: list[int] | None = None) -> list[EventInfo]:
    if years is None:
        current_year = datetime.datetime.now().year
        years = list(range(_FIRST_YEAR, current_year + 1))

    all_events: list[EventInfo] = []
    for year in years:
        url = _LIST_URL.format(base=_BASE_URL, year=year)
        html = await client.get(url)
        events = parse_event_list(html)
        all_events.extend(events)

    return all_events
