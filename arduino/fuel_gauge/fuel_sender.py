"""Fuel sender conversion functions for ESP32 fuel gauge.

Pure math -- no hardware dependencies. Runs on both CPython (tests)
and MicroPython (ESP32).
"""

from adc_utils import adc_to_voltage  # noqa: F401 (re-exported for main.py)


def voltage_to_resistance(voltage, r_ref, v_ref=3.3):
    """Convert ADC voltage to sender resistance via voltage divider formula.

    Circuit: V_ref -> R_ref -> ADC junction -> R_sender -> GND
    V_adc = V_ref * R_sender / (R_ref + R_sender)
    Solving: R_sender = R_ref * V_adc / (V_ref - V_adc)

    Returns resistance in ohms. Returns 0.0 if voltage >= v_ref or <= 0.
    """
    if voltage >= v_ref:
        return 0.0
    if voltage <= 0.0:
        return 0.0
    return r_ref * voltage / (v_ref - voltage)


def resistance_to_fuel_percent(resistance, r_full, r_empty):
    """Map sender resistance to fuel level percentage.

    Linear interpolation between calibrated endpoints.
    r_full: resistance at full tank (low, e.g. 20 ohms)
    r_empty: resistance at empty tank (high, e.g. 790 ohms)
    """
    if r_empty == r_full:
        return 0.0
    # Lower resistance = fuller tank
    level = (r_empty - resistance) / (r_empty - r_full) * 100.0
    return max(0.0, min(100.0, level))


def ema_smooth(new_value, prev_smoothed, alpha=0.3):
    """Exponential moving average filter.

    alpha: weight for new value (0-1). Higher = less smoothing.
    If prev_smoothed is None (first reading), returns new_value.
    """
    if prev_smoothed is None:
        return new_value
    return alpha * new_value + (1.0 - alpha) * prev_smoothed
