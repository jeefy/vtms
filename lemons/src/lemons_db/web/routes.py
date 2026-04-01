from __future__ import annotations

import os

from fastapi import APIRouter, Request
from fastapi.responses import HTMLResponse
from fastapi.templating import Jinja2Templates

from lemons_db.web import queries

_TEMPLATES_DIR = os.path.join(os.path.dirname(__file__), "templates")
templates = Jinja2Templates(directory=_TEMPLATES_DIR)

router = APIRouter()


@router.get("/", response_class=HTMLResponse)
def index(request: Request) -> HTMLResponse:
    conn = request.app.state.db
    stats = queries.dashboard_stats(conn)
    recent = queries.recent_events(conn, limit=10)
    return templates.TemplateResponse(
        request=request,
        name="index.html",
        context={"stats": stats, "recent_events": recent},
    )


@router.get("/events", response_class=HTMLResponse)
def events(
    request: Request,
    year: int | None = None,
    track: str | None = None,
) -> HTMLResponse:
    conn = request.app.state.db
    rows = queries.list_events(conn, year=year, track=track)
    return templates.TemplateResponse(
        request=request,
        name="events.html",
        context={"events": rows, "year": year, "track": track},
    )


@router.get("/events/{event_id}", response_class=HTMLResponse)
def event_detail(request: Request, event_id: int) -> HTMLResponse:
    conn = request.app.state.db
    event = queries.event_detail(conn, event_id)
    entries = queries.event_entries(conn, event_id)
    return templates.TemplateResponse(
        request=request,
        name="event_detail.html",
        context={"event": event, "entries": entries},
    )


@router.get("/teams", response_class=HTMLResponse)
def teams(
    request: Request,
    q: str | None = None,
    state: str | None = None,
) -> HTMLResponse:
    conn = request.app.state.db
    rows = queries.list_teams(conn, q=q, state=state)
    return templates.TemplateResponse(
        request=request,
        name="teams.html",
        context={"teams": rows, "q": q, "state": state},
    )


@router.get("/teams/{team_id}", response_class=HTMLResponse)
def team_detail(request: Request, team_id: int) -> HTMLResponse:
    conn = request.app.state.db
    team = queries.team_detail(conn, team_id)
    entries = queries.team_entries(conn, team_id)
    return templates.TemplateResponse(
        request=request,
        name="team_detail.html",
        context={"team": team, "entries": entries},
    )


@router.get("/cars", response_class=HTMLResponse)
def cars(request: Request) -> HTMLResponse:
    conn = request.app.state.db
    rows = queries.car_leaderboard(conn)
    return templates.TemplateResponse(
        request=request,
        name="cars.html",
        context={"cars": rows},
    )


@router.get("/cars/search", response_class=HTMLResponse)
def cars_search(
    request: Request,
    make: str | None = None,
    model: str | None = None,
    year_min: int | None = None,
    year_max: int | None = None,
) -> HTMLResponse:
    conn = request.app.state.db
    rows = queries.car_search(conn, make=make, model=model, year_min=year_min, year_max=year_max)
    return templates.TemplateResponse(
        request=request,
        name="car_search.html",
        context={
            "results": rows,
            "make": make,
            "model": model,
            "year_min": year_min,
            "year_max": year_max,
        },
    )


@router.get("/tracks", response_class=HTMLResponse)
def tracks(request: Request) -> HTMLResponse:
    conn = request.app.state.db
    rows = queries.list_tracks(conn)
    return templates.TemplateResponse(
        request=request,
        name="tracks.html",
        context={"tracks": rows},
    )


@router.get("/tracks/{track_id}", response_class=HTMLResponse)
def track_detail(request: Request, track_id: int) -> HTMLResponse:
    conn = request.app.state.db
    track = queries.track_detail(conn, track_id)
    events = queries.track_events(conn, track_id)
    return templates.TemplateResponse(
        request=request,
        name="track_detail.html",
        context={"track": track, "events": events},
    )


@router.get("/stats", response_class=HTMLResponse)
def stats(request: Request) -> HTMLResponse:
    conn = request.app.state.db
    data = queries.aggregate_stats(conn)
    return templates.TemplateResponse(
        request=request,
        name="stats.html",
        context=data,
    )


@router.get("/query", response_class=HTMLResponse)
def query_page(request: Request, q: str | None = None) -> HTMLResponse:
    conn = request.app.state.db
    columns: list[str] = []
    rows: list[object] = []
    error: str | None = None

    if q:
        stripped = q.strip()
        if not stripped.upper().startswith("SELECT"):
            error = "Only SELECT queries are allowed."
        else:
            try:
                cursor = conn.execute(stripped)
                columns = [desc[0] for desc in cursor.description or []]
                rows = cursor.fetchmany(1000)
            except Exception as exc:
                error = str(exc)

    return templates.TemplateResponse(
        request=request,
        name="query.html",
        context={"q": q, "columns": columns, "rows": rows, "error": error},
    )
