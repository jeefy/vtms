"""FuelWatcher — detects refuelling events from MQTT fuel level data."""

import logging
from collections import deque

logger = logging.getLogger("vtms_ingest")


class FuelWatcher:
    """Monitors fuel level readings and detects refuelling events.

    Maintains a rolling window of (timestamp, fuel_percent) readings.
    When the current level exceeds the window minimum by >= threshold,
    a refuel event is recorded.
    """

    def __init__(
        self,
        threshold_pct: float = 30.0,
        window_secs: int = 300,
        cooldown_secs: int = 300,
    ):
        self.threshold_pct = threshold_pct
        self.window_secs = window_secs
        self.cooldown_secs = cooldown_secs
        self._readings: deque[tuple[float, float]] = deque()
        self._last_trigger_ts: float = 0.0

    def record(self, ts: float, fuel_pct: float) -> None:
        """Record a fuel level reading and check for refuel."""
        cutoff = ts - self.window_secs
        while self._readings and self._readings[0][0] < cutoff:
            self._readings.popleft()

        self._readings.append((ts, fuel_pct))

        if len(self._readings) < 2:
            return

        if ts - self._last_trigger_ts < self.cooldown_secs:
            return

        min_pct = min(pct for _, pct in self._readings)
        delta = fuel_pct - min_pct

        if delta >= self.threshold_pct:
            session_id = self._get_active_session_id()
            if session_id is not None:
                self._insert_refuel_event(session_id, min_pct, fuel_pct, ts)
                self._last_trigger_ts = ts
                logger.info(
                    "Refuel detected: %.1f%% → %.1f%% (session %d)",
                    min_pct,
                    fuel_pct,
                    session_id,
                )

    def _get_active_session_id(self) -> int | None:
        """Query DB for the active session. Override in tests."""
        raise NotImplementedError("Must be wired to a DB connection")

    def _insert_refuel_event(
        self, session_id: int, fuel_start: float, fuel_end: float, ts: float
    ) -> None:
        """Insert a refuel event into the DB. Override in tests."""
        raise NotImplementedError("Must be wired to a DB connection")
