"""Tests for FuelWatcher refuel detection logic."""

import time
from unittest.mock import MagicMock

import pytest

from vtms_ingest.fuel_watcher import FuelWatcher


def _make_watcher(**overrides) -> FuelWatcher:
    defaults = {
        "threshold_pct": 30.0,
        "window_secs": 300,
        "cooldown_secs": 300,
    }
    defaults.update(overrides)
    watcher = FuelWatcher(**defaults)
    watcher._get_active_session_id = MagicMock(return_value=1)
    watcher._insert_refuel_event = MagicMock()
    return watcher


class TestRefuelDetection:

    def test_detects_large_increase(self):
        w = _make_watcher(window_secs=300)
        now = time.time()
        w.record(now - 60, 25.0)
        w.record(now - 30, 22.0)
        w.record(now, 20.0)
        w.record(now + 120, 60.0)
        w.record(now + 180, 90.0)
        assert w._insert_refuel_event.called
        args = w._insert_refuel_event.call_args[0]
        assert args[0] == 1
        assert args[1] == pytest.approx(20.0)
        # Trigger fires at now+120 (60%-20%=40 >= threshold=30); now+180 is within cooldown
        assert args[2] == pytest.approx(60.0)

    def test_ignores_small_increase(self):
        w = _make_watcher(window_secs=300)
        now = time.time()
        w.record(now - 60, 50.0)
        w.record(now - 30, 48.0)
        w.record(now, 55.0)
        assert not w._insert_refuel_event.called

    def test_ignores_decrease(self):
        w = _make_watcher(window_secs=300)
        now = time.time()
        w.record(now - 60, 80.0)
        w.record(now - 30, 70.0)
        w.record(now, 60.0)
        assert not w._insert_refuel_event.called

    def test_cooldown_prevents_duplicate(self):
        w = _make_watcher(window_secs=300, cooldown_secs=300)
        now = time.time()
        w.record(now - 60, 20.0)
        w.record(now, 90.0)
        assert w._insert_refuel_event.call_count == 1
        w.record(now + 10, 92.0)
        assert w._insert_refuel_event.call_count == 1

    def test_second_refuel_after_cooldown(self):
        w = _make_watcher(window_secs=300, cooldown_secs=60)
        now = time.time()
        w.record(now - 60, 20.0)
        w.record(now, 90.0)
        assert w._insert_refuel_event.call_count == 1
        w.record(now + 120, 25.0)
        w.record(now + 180, 85.0)
        assert w._insert_refuel_event.call_count == 2

    def test_no_active_session_skips(self):
        w = _make_watcher(window_secs=300)
        w._get_active_session_id = MagicMock(return_value=None)
        now = time.time()
        w.record(now - 60, 20.0)
        w.record(now, 90.0)
        assert not w._insert_refuel_event.called

    def test_window_trims_old_readings(self):
        w = _make_watcher(window_secs=60)
        now = time.time()
        w.record(now - 120, 10.0)
        w.record(now - 30, 50.0)
        w.record(now, 55.0)
        assert not w._insert_refuel_event.called
