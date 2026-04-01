# Lemons Race Results Database — Design Document

**Date:** 2026-03-31
**Status:** Approved

## Vision

A queryable database of every 24 Hours of Lemons race result, with a lightweight web UI for exploring statistics by car model, team, track, and region. Answers questions like "How fast should an early 00s Honda Accord go around Road America?" and "How many teams are from Minnesota?" — a companion tool for the VTMS telemetry stack, but not directly integrated with it.

## User Context

- Lemons has no public API and no existing open-source dataset — this is greenfield
- Race results are posted as HTML pages on `24hoursoflemons.com` with detailed lap data on SpeedHive (MyLaps)
- Community members have manually compiled Excel files, confirming demand for this data
- Target audience: Lemons racers who want to benchmark their car/team against the field

## Data Sources

| Source | URL Pattern | Data Available | Scrapability |
|--------|-------------|----------------|--------------|
| Event index | `24hoursoflemons.com/events-results/` | Event name, date, track, result page links | Easy |
| Race results | `24hoursoflemons.com/results-2/?id=XXX` | Winners, class results, team/car/location, awards | Easy |
| Standings | `24hoursoflemons.com/standings/` | Championship points by team/driver/region | Easy |
| SpeedHive | `speedhive.mylaps.com/Organizations/145414` | Lap times, positions, fastest laps | Medium (Phase 3) |

Race IDs are sequential integers — enumerable by scraping the event index page.

## Architecture

```
24hoursoflemons.com
        │
        ▼
  Scraper (Python CLI)
        │  requests + BeautifulSoup
        │  polite delays, idempotent upserts
        ▼
  SQLite database (lemons.db)
        │
        ▼
  FastAPI web server
        │  Jinja2 templates + htmx
        ▼
  Browser (simple query UI)
```

### Why These Choices

- **SQLite**: Zero-config, single file, easy to share/backup. The dataset is read-heavy and small enough (thousands of events, not millions of rows) that SQLite is ideal.
- **FastAPI + Jinja2 + htmx**: Self-contained in one Python package. No separate frontend build step. htmx gives interactive filtering without a JS framework. Keeps the entire project in one `lemons/` directory.
- **BeautifulSoup**: Battle-tested HTML parser. The source pages are simple HTML tables — no JS rendering needed.

## Data Model

### tracks

```sql
CREATE TABLE IF NOT EXISTS tracks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  city TEXT,
  state TEXT,
  miles REAL
);
```

### events

```sql
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id INTEGER UNIQUE,          -- race ID from lemons website
  track_id INTEGER REFERENCES tracks(id),
  name TEXT NOT NULL,
  date TEXT,                          -- ISO 8601 date
  source_url TEXT,
  speedhive_url TEXT
);

CREATE INDEX IF NOT EXISTS idx_events_track ON events(track_id);
CREATE INDEX IF NOT EXISTS idx_events_date ON events(date);
```

### teams

```sql
CREATE TABLE IF NOT EXISTS teams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  city TEXT,
  state TEXT,
  UNIQUE(name, city, state)
);

CREATE INDEX IF NOT EXISTS idx_teams_state ON teams(state);
```

### entries

Junction of team + car + event. One row per team-car-event appearance.

```sql
CREATE TABLE IF NOT EXISTS entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES events(id),
  team_id INTEGER NOT NULL REFERENCES teams(id),
  car_number INTEGER,
  car_make TEXT,
  car_model TEXT,
  car_year INTEGER,
  car_class TEXT,                     -- A, B, C
  UNIQUE(event_id, team_id, car_number)
);

CREATE INDEX IF NOT EXISTS idx_entries_event ON entries(event_id);
CREATE INDEX IF NOT EXISTS idx_entries_team ON entries(team_id);
CREATE INDEX IF NOT EXISTS idx_entries_car ON entries(car_make, car_model);
```

**Design note**: Car info is denormalized into `entries` rather than a separate `cars` table. Lemons cars are wildly inconsistent across events (same team might register as "Honda Accord", "99 Accord", "'97 Honda Accord EX"). Normalizing into a separate table adds complexity without benefit — better to store the raw text and normalize via queries/views. A future `car_aliases` table could map variants to canonical names.

### results

```sql
CREATE TABLE IF NOT EXISTS results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id INTEGER NOT NULL UNIQUE REFERENCES entries(id),
  finish_position INTEGER,
  class_position INTEGER,
  laps_completed INTEGER,
  best_lap_ms INTEGER,               -- nullable until SpeedHive data
  total_time_ms INTEGER
);

CREATE INDEX IF NOT EXISTS idx_results_position ON results(finish_position);
```

### awards

```sql
CREATE TABLE IF NOT EXISTS awards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id INTEGER NOT NULL REFERENCES entries(id),
  award_type TEXT NOT NULL            -- 'IOE', 'Organizers Choice', 'Heroic Fix', etc.
);

CREATE INDEX IF NOT EXISTS idx_awards_type ON awards(award_type);
```

## Scraper Design

### CLI Interface

```
uv run lemons-scrape             # scrape everything (incremental)
uv run lemons-scrape events      # scrape event index only
uv run lemons-scrape results     # scrape all result pages
uv run lemons-scrape results 433 # scrape specific race ID
```

### Phase 1: Event Index

1. Fetch `https://24hoursoflemons.com/events-results/` (and per-year pages)
2. Parse event list: name, date, track, result page link (extract race ID)
3. Upsert into `events` and `tracks` tables
4. Store `source_id` for deduplication on re-runs

### Phase 2: Race Results

For each event with a `source_id`:

1. Fetch `https://24hoursoflemons.com/results-2/?id={source_id}`
2. Parse result tables: team name, car number, car description, team location, finish position, class, awards
3. Extract SpeedHive URL if present (store for Phase 3)
4. Normalize car description into make/model/year (best-effort regex parsing)
5. Upsert into `teams`, `entries`, `results`, `awards`

### Phase 3: SpeedHive Lap Data (future)

Follow stored SpeedHive URLs to extract per-lap timing. Deferred — the `speedhive-tools` PyPI package may help here.

### Politeness

- 1-2 second delay between requests
- Respect `robots.txt`
- User-Agent identifies the scraper
- Idempotent upserts — safe to re-run without duplicating data

## Web UI

### Routes

| Route | Description |
|-------|-------------|
| `GET /` | Dashboard — total events, teams, cars, recent events |
| `GET /events` | Event list with year/track filters |
| `GET /events/{id}` | Single event results table |
| `GET /teams` | Team search by name, state |
| `GET /teams/{id}` | Team history — all events, cars, results |
| `GET /cars` | Car model leaderboard (most entries, best laps) |
| `GET /cars/search` | Filter by make/model/year range |
| `GET /tracks` | Track list with event counts |
| `GET /tracks/{id}` | Track detail — all events, best laps by car class |
| `GET /stats` | Aggregate statistics — top cars, top teams, regional breakdown |
| `GET /query` | Free-form SQL query page (read-only, for power users) |

### UI Approach

- **Jinja2 templates** with a minimal CSS framework (Pico CSS or similar — classless, ~10KB)
- **htmx** for interactive filtering without full page reloads
- Server-rendered HTML — no JS build step, no node dependencies
- Tables with sortable columns, pagination
- Simple bar/pie charts via lightweight JS library (Chart.js or similar) for stats page

### Example Queries the UI Supports

**"How fast should an early 00s Honda Accord go around Road America?"**
→ `/cars/search?make=Honda&model=Accord&year_min=2000&year_max=2005` filtered to Road America events, showing best lap times

**"How many teams are from Minnesota?"**
→ `/stats` regional breakdown, or `/teams?state=MN` with count header

**"What's the most common car?"**
→ `/cars` sorted by entry count

**"Who has won IOE the most?"**
→ `/stats` awards leaderboard

## Project Structure

```
lemons/
├── pyproject.toml
├── src/
│   └── lemons_db/
│       ├── __init__.py
│       ├── db.py              # SQLite connection, schema migration
│       ├── models.py          # dataclasses for domain objects
│       ├── scraper/
│       │   ├── __init__.py
│       │   ├── client.py      # HTTP client with rate limiting
│       │   ├── events.py      # event index scraper
│       │   ├── results.py     # race results scraper
│       │   └── normalize.py   # car description → make/model/year
│       ├── web/
│       │   ├── __init__.py
│       │   ├── app.py         # FastAPI app factory
│       │   ├── routes.py      # route handlers
│       │   ├── queries.py     # SQL query builders
│       │   ├── static/        # CSS, minimal JS
│       │   └── templates/     # Jinja2 templates
│       └── cli.py             # CLI entry points
├── tests/
│   ├── test_db.py
│   ├── test_normalize.py
│   ├── test_scraper.py
│   └── test_web.py
└── data/                      # .gitignored — scraped DB lives here
    └── .gitkeep
```

## Makefile Targets

```makefile
# ── Python (lemons) ────────────────────────────────────
lemons-install:
	cd lemons && uv sync

lemons-scrape:
	cd lemons && uv run lemons-scrape

lemons-serve:
	cd lemons && uv run lemons-serve

lemons-lint:
	cd lemons && uv run ruff check src/ tests/

lemons-test:
	cd lemons && uv run pytest tests/ -v
```

## Dependencies

| Package | Purpose |
|---------|---------|
| `httpx` | Async-capable HTTP client for scraping |
| `beautifulsoup4` + `lxml` | HTML parsing |
| `fastapi` | Web framework |
| `uvicorn` | ASGI server |
| `jinja2` | Server-side templates |
| `ruff` | Linter/formatter (dev) |
| `pytest` | Tests (dev) |

## Non-Goals (Explicit)

- No integration with VTMS PostgreSQL or MQTT
- No user authentication — read-only public data
- No real-time scraping — batch CLI tool, run manually or via cron
- No SpeedHive lap data in Phase 1-2 (deferred to Phase 3)
- No attempt to deduplicate teams across events (same team with different spelling = different rows for now)

## Future Work

- **Phase 3**: SpeedHive lap timing integration via `speedhive-tools` or custom scraper
- **Car normalization**: Alias table mapping "99 Accord" → "Honda Accord 1999"
- **Team deduplication**: Fuzzy matching to link teams across events
- **Data export**: CSV/JSON download endpoints
- **Charts**: Trend lines (car popularity over years, regional growth)
