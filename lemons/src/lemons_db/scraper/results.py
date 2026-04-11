from __future__ import annotations

import re

from bs4 import BeautifulSoup

from lemons_db.models import AwardResult, RaceResults
from lemons_db.normalize import parse_entry_line
from lemons_db.scraper.client import LemonsClient

_BASE_URL = "https://24hoursoflemons.com"


def parse_race_results(html: str, source_id: int) -> RaceResults:
    soup = BeautifulSoup(html, "lxml")

    speedhive_url: str | None = None
    for link in soup.find_all("a", href=True):
        if "speedhive.mylaps.com" in link["href"]:
            speedhive_url = link["href"]
            break

    event_name = ""
    location = ""
    date_text = ""

    h1 = soup.find("h1")
    if h1:
        event_name = h1.get_text(strip=True)

    h2_tags = soup.find_all("h2")
    for h2 in h2_tags:
        text = h2.get_text(strip=True)
        if text and not event_name:
            event_name = text
        elif text and not location:
            location = text
        elif text and not date_text:
            date_text = text

    title_tag = soup.find("title")
    if title_tag and not event_name:
        event_name = title_tag.get_text(strip=True)

    awards: list[AwardResult] = []

    for box in soup.select("div.bg-yellow"):
        h4 = box.find("h4")
        h3 = box.find("h3")
        p_tag = box.find("p")

        if not (h4 and h3 and p_tag):
            continue

        award_type = h4.get_text(strip=True)
        team_name = h3.get_text(strip=True)

        raw_p = p_tag.get_text(separator=" ", strip=True)
        raw_p = re.sub(r"\s+", " ", raw_p).strip()

        car_number, car_description, team_location = parse_entry_line(raw_p)

        awards.append(
            AwardResult(
                award_type=award_type,
                team_name=team_name,
                car_number=car_number,
                car_description=car_description or "",
                team_location=team_location or "",
            )
        )

    return RaceResults(
        source_id=source_id,
        event_name=event_name,
        location=location,
        date_text=date_text,
        speedhive_url=speedhive_url,
        awards=awards,
    )


async def scrape_results(client: LemonsClient, source_id: int) -> RaceResults:
    url_primary = f"{_BASE_URL}/results-2/?id={source_id}"
    url_fallback = f"{_BASE_URL}/results/?id={source_id}"

    try:
        html = await client.get(url_primary)
        if "bg-yellow" in html or "Winner" in html:
            return parse_race_results(html, source_id)
    except Exception:
        pass

    html = await client.get(url_fallback)
    return parse_race_results(html, source_id)
