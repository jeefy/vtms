"""Tests for helper functions in main module."""

from gopro_ble.main import _detect_preset, _calc_storage_gb


def test_detect_preset_video():
    assert _detect_preset(1000) == "video"


def test_detect_preset_photo():
    assert _detect_preset(1001) == "photo"


def test_detect_preset_timelapse():
    assert _detect_preset(1002) == "timelapse"


def test_detect_preset_none():
    assert _detect_preset(None) == "video"


def test_calc_storage_gb():
    assert _calc_storage_gb(1048576) == 1.0


def test_calc_storage_gb_none():
    assert _calc_storage_gb(None) is None


def test_calc_storage_gb_zero():
    assert _calc_storage_gb(0) == 0.0
