"""Structured JSON progress reporting for machine consumption."""

from __future__ import annotations

import json
import sys
from typing import IO, Any


class ProgressReporter:
    """Emits one JSON object per line for each pipeline event."""

    def __init__(self, stream: IO[str] | None = None) -> None:
        self._stream = stream or sys.stdout

    def _emit(self, data: dict[str, Any]) -> None:
        self._stream.write(json.dumps(data) + "\n")
        self._stream.flush()

    def stage(self, stage: str, message: str) -> None:
        self._emit({"event": "stage", "stage": stage, "message": message})

    def file(self, action: str, file: str, bytes: int, *, done: int, total: int) -> None:
        self._emit({"event": "file", "action": action, "file": file, "bytes": bytes, "done": done, "total": total})

    def stage_done(self, stage: str, **kwargs: Any) -> None:
        self._emit({"event": "stage_done", "stage": stage, **kwargs})

    def merge(self, files: list[str], output: str) -> None:
        self._emit({"event": "merge", "files": files, "output": output})

    def gps(self, file: str, points: int, output: str) -> None:
        self._emit({"event": "gps", "file": file, "points": points, "output": output})

    def done(self, message: str) -> None:
        self._emit({"event": "done", "message": message})

    def error(self, stage: str, message: str) -> None:
        self._emit({"event": "error", "stage": stage, "message": message})
