"""Tests for GPS extraction from GPMF data."""

import struct
from datetime import datetime, timezone

from vtms_gopro_dump.gps import GPSPoint, parse_gpmf_gps, points_to_gpx


def _make_gpmf_container(fourcc: bytes, payload: bytes) -> bytes:
    """Build a GPMF container record (type=0)."""
    count = len(payload)
    return fourcc + b"\x00\x00" + struct.pack(">H", count) + payload


def _make_gpmf_record(fourcc: bytes, type_char: str, size: int, count: int, payload: bytes) -> bytes:
    """Build a GPMF data record."""
    padded = payload + b"\x00" * ((4 - len(payload) % 4) % 4)
    return fourcc + bytes([ord(type_char), size]) + struct.pack(">H", count) + padded


def _build_gps5_sample() -> bytes:
    """Build a minimal GPMF stream with one GPS5 sample."""
    # DEVC container
    # SCAL: scale factors [10000000, 10000000, 1000, 100, 100]
    scal_payload = struct.pack(">5l", 10000000, 10000000, 1000, 100, 100)
    scal = _make_gpmf_record(b"SCAL", "l", 4, 5, scal_payload)

    # GPSU: timestamp "260406142315.000"
    ts_bytes = b"260406142315.000"
    gpsu = _make_gpmf_record(b"GPSU", "U", 1, len(ts_bytes), ts_bytes)

    # GPSF: fix = 3 (3D fix)
    gpsf_payload = struct.pack(">L", 3)
    gpsf = _make_gpmf_record(b"GPSF", "L", 4, 1, gpsf_payload)

    # GPS5: lat=37.7749 * 10^7, lon=-122.4194 * 10^7, alt=10 * 10^3, speed=5 * 100, speed3d=5 * 100
    gps5_payload = struct.pack(
        ">5l", 377749000, -1224194000, 10000, 500, 500
    )
    gps5 = _make_gpmf_record(b"GPS5", "l", 4, 5, gps5_payload)

    strm_contents = scal + gpsu + gpsf + gps5
    strm = _make_gpmf_container(b"STRM", strm_contents)
    devc = _make_gpmf_container(b"DEVC", strm)

    return devc


class TestParseGpmfGps:
    """Test GPMF binary parsing."""

    def test_extracts_gps5_point(self):
        data = _build_gps5_sample()
        points = parse_gpmf_gps(data)

        assert len(points) == 1
        pt = points[0]
        assert abs(pt.latitude - 37.7749) < 0.001
        assert abs(pt.longitude - (-122.4194)) < 0.001
        assert abs(pt.altitude - 10.0) < 0.1
        assert abs(pt.speed - 5.0) < 0.1
        assert pt.timestamp == datetime(2026, 4, 6, 14, 23, 15, tzinfo=timezone.utc)

    def test_skips_no_fix(self):
        """GPS5 data with fix=0 should be skipped."""
        scal_payload = struct.pack(">5l", 10000000, 10000000, 1000, 100, 100)
        scal = _make_gpmf_record(b"SCAL", "l", 4, 5, scal_payload)

        gpsu = _make_gpmf_record(b"GPSU", "U", 1, 16, b"260406142315.000")

        # fix = 0 (no fix)
        gpsf = _make_gpmf_record(b"GPSF", "L", 4, 1, struct.pack(">L", 0))

        gps5 = _make_gpmf_record(
            b"GPS5", "l", 4, 5,
            struct.pack(">5l", 377749000, -1224194000, 10000, 500, 500),
        )

        strm = _make_gpmf_container(b"STRM", scal + gpsu + gpsf + gps5)
        devc = _make_gpmf_container(b"DEVC", strm)

        points = parse_gpmf_gps(devc)
        assert len(points) == 0

    def test_empty_data(self):
        points = parse_gpmf_gps(b"")
        assert points == []

    def test_truncated_data(self):
        points = parse_gpmf_gps(b"\x00\x01\x02")
        assert points == []


class TestPointsToGpx:
    """Test GPX generation."""

    def test_generates_valid_gpx(self):
        points = [
            GPSPoint(37.7749, -122.4194, 10.0, 5.0,
                     datetime(2026, 4, 6, 14, 0, 0, tzinfo=timezone.utc)),
            GPSPoint(37.7750, -122.4195, 11.0, 6.0,
                     datetime(2026, 4, 6, 14, 0, 1, tzinfo=timezone.utc)),
        ]

        gpx_xml = points_to_gpx(points, name="test-track")

        assert '<?xml' in gpx_xml
        assert '<gpx' in gpx_xml
        assert 'test-track' in gpx_xml
        assert '37.7749' in gpx_xml
        assert '-122.4194' in gpx_xml

    def test_empty_points(self):
        gpx_xml = points_to_gpx([], name="empty")
        assert '<gpx' in gpx_xml
