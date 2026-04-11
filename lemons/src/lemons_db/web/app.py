from __future__ import annotations

import os
import sqlite3
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates

from lemons_db import db as dbmod

_DEFAULT_DB = os.path.join(os.path.dirname(__file__), "..", "..", "..", "data", "lemons.db")

_STATIC_DIR = os.path.join(os.path.dirname(__file__), "static")
_TEMPLATES_DIR = os.path.join(os.path.dirname(__file__), "templates")

templates = Jinja2Templates(directory=_TEMPLATES_DIR)


def _open_db(db_path: str) -> sqlite3.Connection:
    conn = sqlite3.connect(db_path, check_same_thread=False)
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    conn.row_factory = sqlite3.Row
    return conn


@asynccontextmanager
async def _lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    db_path = os.environ.get("LEMONS_DB_PATH", _DEFAULT_DB)
    db_path = os.path.abspath(db_path)
    os.makedirs(os.path.dirname(db_path), exist_ok=True)
    conn = _open_db(db_path)
    dbmod.migrate(conn)
    app.state.db = conn
    yield
    conn.close()


def create_app() -> FastAPI:
    app = FastAPI(title="Lemons Race Results", lifespan=_lifespan)
    app.mount("/static", StaticFiles(directory=_STATIC_DIR), name="static")

    from lemons_db.web import routes

    app.include_router(routes.router)
    return app
