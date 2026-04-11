"""Tests for fuel sender conversion functions.

Run on host with CPython/pytest. Same functions run on ESP32 MicroPython.
"""

import sys
import os

# Add parent directory so we can import fuel_sender module
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "common"))

import pytest


class TestVoltageToResistance:
    """Test voltage divider resistance calculation."""

    def test_midpoint_voltage(self):
        from fuel_sender import voltage_to_resistance

        # V = V_ref * R / (R_ref + R) => at V = V_ref/2, R = R_ref
        r = voltage_to_resistance(1.65, r_ref=100.0, v_ref=3.3)
        assert abs(r - 100.0) < 0.1

    def test_low_voltage_low_resistance(self):
        from fuel_sender import voltage_to_resistance

        # Low voltage = low resistance (full tank)
        r = voltage_to_resistance(0.55, r_ref=100.0, v_ref=3.3)
        assert r > 0
        assert r < 30  # should be ~20 ohms

    def test_high_voltage_high_resistance(self):
        from fuel_sender import voltage_to_resistance

        # High voltage = high resistance (empty tank)
        r = voltage_to_resistance(2.93, r_ref=100.0, v_ref=3.3)
        assert r > 500  # should be ~790 ohms

    def test_zero_voltage(self):
        from fuel_sender import voltage_to_resistance

        r = voltage_to_resistance(0.0, r_ref=100.0, v_ref=3.3)
        assert r == 0.0

    def test_at_vref(self):
        from fuel_sender import voltage_to_resistance

        r = voltage_to_resistance(3.3, r_ref=100.0, v_ref=3.3)
        assert r == 0.0

    def test_above_vref(self):
        from fuel_sender import voltage_to_resistance

        r = voltage_to_resistance(3.5, r_ref=100.0, v_ref=3.3)
        assert r == 0.0

    def test_known_resistance_full(self):
        """Verify round-trip: known R -> expected V -> calculated R."""
        from fuel_sender import voltage_to_resistance

        # R_sender = 20, R_ref = 100 => V = 3.3 * 20 / 120 = 0.55V
        r = voltage_to_resistance(0.55, r_ref=100.0, v_ref=3.3)
        assert abs(r - 20.0) < 0.5

    def test_known_resistance_empty(self):
        """Verify round-trip for empty tank resistance."""
        from fuel_sender import voltage_to_resistance

        # R_sender = 790, R_ref = 100 => V = 3.3 * 790 / 890
        v = 3.3 * 790 / (100 + 790)
        r = voltage_to_resistance(v, r_ref=100.0, v_ref=3.3)
        assert abs(r - 790.0) < 0.5


class TestResistanceToFuelPercent:
    """Test resistance-to-fuel-level mapping."""

    def test_full(self):
        from fuel_sender import resistance_to_fuel_percent

        level = resistance_to_fuel_percent(20.0, r_full=20.0, r_empty=790.0)
        assert abs(level - 100.0) < 0.1

    def test_empty(self):
        from fuel_sender import resistance_to_fuel_percent

        level = resistance_to_fuel_percent(790.0, r_full=20.0, r_empty=790.0)
        assert abs(level - 0.0) < 0.1

    def test_half(self):
        from fuel_sender import resistance_to_fuel_percent

        mid_r = (20.0 + 790.0) / 2  # 405 ohms
        level = resistance_to_fuel_percent(mid_r, r_full=20.0, r_empty=790.0)
        assert abs(level - 50.0) < 0.1

    def test_clamps_below_full(self):
        from fuel_sender import resistance_to_fuel_percent

        # Resistance below full (shouldn't happen, but clamp)
        level = resistance_to_fuel_percent(5.0, r_full=20.0, r_empty=790.0)
        assert level == 100.0

    def test_clamps_above_empty(self):
        from fuel_sender import resistance_to_fuel_percent

        # Resistance above empty
        level = resistance_to_fuel_percent(1000.0, r_full=20.0, r_empty=790.0)
        assert level == 0.0

    def test_equal_calibration_returns_zero(self):
        from fuel_sender import resistance_to_fuel_percent

        level = resistance_to_fuel_percent(100.0, r_full=100.0, r_empty=100.0)
        assert level == 0.0


class TestEMA:
    """Test exponential moving average smoothing."""

    def test_first_reading(self):
        from fuel_sender import ema_smooth

        result = ema_smooth(100.0, None, alpha=0.3)
        assert result == 100.0

    def test_smoothing(self):
        from fuel_sender import ema_smooth

        result = ema_smooth(100.0, 50.0, alpha=0.3)
        expected = 0.3 * 100.0 + 0.7 * 50.0  # 65.0
        assert abs(result - expected) < 0.01

    def test_no_change(self):
        from fuel_sender import ema_smooth

        result = ema_smooth(50.0, 50.0, alpha=0.3)
        assert abs(result - 50.0) < 0.01
