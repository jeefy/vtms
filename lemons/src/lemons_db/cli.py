from __future__ import annotations

import argparse
import asyncio
import logging
import os
import sys

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
logger = logging.getLogger(__name__)

_DEFAULT_DB = os.path.join(os.path.dirname(__file__), "..", "..", "..", "data", "lemons.db")


def _resolve_db_path(path: str) -> str:
    return os.path.abspath(path)


async def _run_scrape_events(db_path: str, years: list[int] | None) -> None:
    from lemons_db import db as dbmod
    from lemons_db.scraper.client import LemonsClient
    from lemons_db.scraper.events import scrape_events

    conn = dbmod.get_db(db_path)
    dbmod.migrate(conn)

    async with LemonsClient() as client:
        events = await scrape_events(client, years)

    logger.info("Fetched %d events", len(events))

    for event in events:
        parts = event.location.rsplit(",", 1)
        track_name = parts[0].strip()
        city_state = parts[1].strip() if len(parts) > 1 else None

        city: str | None = None
        state: str | None = None
        if city_state:
            cs_parts = city_state.rsplit(" ", 1)
            if len(cs_parts) == 2:
                city = cs_parts[0].strip()
                state = cs_parts[1].strip()
            else:
                city = city_state

        track_id = dbmod.upsert_track(conn, track_name, city, state)
        dbmod.upsert_event(
            conn,
            source_id=event.source_id,
            track_id=track_id,
            name=event.name,
            date=event.date,
            source_url=event.results_url,
            speedhive_url=None,
        )

    logger.info("Events stored in %s", db_path)
    conn.close()


async def _run_scrape_results(db_path: str, race_ids: list[int] | None) -> None:
    from lemons_db import db as dbmod
    from lemons_db.normalize import parse_car_description
    from lemons_db.scraper.client import LemonsClient
    from lemons_db.scraper.results import scrape_results

    conn = dbmod.get_db(db_path)
    dbmod.migrate(conn)

    if race_ids is None:
        rows = conn.execute("SELECT source_id FROM events WHERE source_id IS NOT NULL").fetchall()
        race_ids = [row["source_id"] for row in rows]

    logger.info("Scraping results for %d races", len(race_ids))

    async with LemonsClient() as client:
        for source_id in race_ids:
            logger.info("Fetching results for race %d", source_id)
            try:
                results = await scrape_results(client, source_id)
            except Exception as exc:
                logger.warning("Failed to fetch race %d: %s", source_id, exc)
                continue

            event_row = conn.execute(
                "SELECT id FROM events WHERE source_id = ?", (source_id,)
            ).fetchone()
            if not event_row:
                logger.warning("Race %d not in DB, skipping results", source_id)
                continue

            event_id = event_row["id"]

            if results.speedhive_url:
                conn.execute(
                    "UPDATE events SET speedhive_url = ? WHERE id = ?",
                    (results.speedhive_url, event_id),
                )
                conn.commit()

            for award in results.awards:
                team_id = dbmod.upsert_team(conn, award.team_name, None, None)
                year, make, model = parse_car_description(award.car_description)
                entry_id = dbmod.upsert_entry(
                    conn,
                    event_id=event_id,
                    team_id=team_id,
                    car_number=award.car_number,
                    car_make=make,
                    car_model=model,
                    car_year=year,
                    car_class=None,
                )
                dbmod.insert_award(conn, entry_id, award.award_type)

    logger.info("Results stored in %s", db_path)
    conn.close()


async def _run_scrape_all(db_path: str) -> None:
    await _run_scrape_events(db_path, None)
    await _run_scrape_results(db_path, None)


def scrape() -> None:
    parser = argparse.ArgumentParser(prog="lemons-scrape", description="Scrape 24h Lemons data")
    parser.add_argument(
        "--db",
        default=_DEFAULT_DB,
        help="Path to SQLite database (default: data/lemons.db)",
    )
    subparsers = parser.add_subparsers(dest="subcommand")

    events_parser = subparsers.add_parser("events", help="Scrape event listings")
    events_parser.add_argument(
        "--years",
        nargs="+",
        type=int,
        metavar="YEAR",
        help="Years to scrape (default: all 2011-current)",
    )

    results_parser = subparsers.add_parser("results", help="Scrape race results")
    results_parser.add_argument(
        "race_ids",
        nargs="*",
        type=int,
        metavar="ID",
        help="Race IDs to scrape (default: all events in DB)",
    )

    subparsers.add_parser("all", help="Scrape everything (events + results)")

    args = parser.parse_args()
    db_path = _resolve_db_path(args.db)

    os.makedirs(os.path.dirname(db_path), exist_ok=True)

    if args.subcommand == "events":
        asyncio.run(_run_scrape_events(db_path, args.years or None))
    elif args.subcommand == "results":
        asyncio.run(_run_scrape_results(db_path, args.race_ids or None))
    else:
        asyncio.run(_run_scrape_all(db_path))

    sys.exit(0)


def serve() -> None:
    import uvicorn

    uvicorn.run(
        "lemons_db.web.app:create_app",
        host="0.0.0.0",
        port=8100,
        factory=True,
        reload=False,
    )
