"""Extract GPS telemetry from GoPro MP4 files via GPMF binary stream."""

from __future__ import annotations

import struct
import subprocess
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path

import gpxpy
import gpxpy.gpx


@dataclass
class GPSPoint:
    """A single GPS reading."""

    latitude: float
    longitude: float
    altitude: float
    speed: float
    timestamp: datetime


def extract_gpmf_stream(video: Path) -> bytes:
    """Extract raw GPMF binary data from a GoPro MP4 using ffmpeg."""
    result = subprocess.run(
        [
            "ffmpeg", "-v", "quiet",
            "-i", str(video),
            "-map", "0:d:0",
            "-f", "rawvideo", "-codec", "copy", "-",
        ],
        capture_output=True,
    )
    if result.returncode != 0:
        raise RuntimeError(
            f"ffmpeg failed to extract GPMF stream from {video.name}"
        )
    return result.stdout


def parse_gpmf_gps(data: bytes) -> list[GPSPoint]:
    """Parse GPMF binary data and extract GPS points.

    Scans for GPS5 records (lat, lon, alt, speed2d, speed3d) with
    their SCAL (scale), GPSU (timestamp), and GPSF (fix) context.
    """
    points: list[GPSPoint] = []
    offset = 0
    current_scal: tuple[int, ...] | None = None
    current_time: datetime | None = None
    current_fix = 0

    while offset + 8 <= len(data):
        fourcc = data[offset:offset + 4]
        type_char = data[offset + 4]
        size = data[offset + 5]
        count = struct.unpack(">H", data[offset + 6:offset + 8])[0]

        if type_char == 0:
            # Container record — skip header, recurse into contents
            offset += 8
            continue

        data_size = size * count
        padded_size = (data_size + 3) & ~3

        if offset + 8 + data_size > len(data):
            break

        payload = data[offset + 8:offset + 8 + data_size]

        if fourcc == b"SCAL":
            if type_char == ord("l") and data_size >= 4:
                n = data_size // 4
                current_scal = struct.unpack(f">{n}l", payload[:n * 4])
            elif type_char == ord("s") and data_size >= 2:
                n = data_size // 2
                current_scal = struct.unpack(f">{n}h", payload[:n * 2])

        elif fourcc == b"GPSU":
            ts_str = payload.decode("ascii", errors="replace").rstrip("\x00")
            try:
                current_time = datetime.strptime(
                    ts_str, "%y%m%d%H%M%S.%f"
                ).replace(tzinfo=timezone.utc)
            except ValueError:
                pass

        elif fourcc == b"GPSF":
            if data_char_is_unsigned(type_char) and data_size >= 4:
                current_fix = struct.unpack(">L", payload[:4])[0]

        elif fourcc == b"GPS5" and current_scal and current_fix >= 2:
            _parse_gps5(payload, data_size, current_scal, current_time, points)

        elif fourcc == b"GPS9" and current_fix >= 2:
            _parse_gps9(payload, data_size, points)

        offset += 8 + padded_size

    return points


def data_char_is_unsigned(type_char: int) -> bool:
    """Check if a GPMF type character represents an unsigned integer."""
    return type_char in (ord("B"), ord("L"), ord("S"), ord("J"))


def _scale_value(raw: int, scal: tuple[int, ...], idx: int) -> float:
    """Apply GPMF scale factor — single or per-field."""
    s = scal[idx] if idx < len(scal) else scal[0]
    return raw / s if s != 0 else float(raw)


def _parse_gps5(
    payload: bytes,
    data_size: int,
    scal: tuple[int, ...],
    base_time: datetime | None,
    points: list[GPSPoint],
) -> None:
    """Parse GPS5 records: [lat, lon, alt, speed2d, speed3d] as int32."""
    record_size = 5 * 4
    n_samples = data_size // record_size

    for i in range(n_samples):
        off = i * record_size
        if off + record_size > len(payload):
            break
        values = struct.unpack(">5l", payload[off:off + record_size])

        lat = _scale_value(values[0], scal, 0)
        lon = _scale_value(values[1], scal, 1)
        alt = _scale_value(values[2], scal, 2)
        speed = _scale_value(values[3], scal, 3)

        if base_time and n_samples > 1:
            ts = base_time + timedelta(seconds=i / 18.0)
        else:
            ts = base_time

        if ts and abs(lat) > 0.001 and abs(lon) > 0.001:
            points.append(GPSPoint(lat, lon, alt, speed, ts))


def _parse_gps9(
    payload: bytes,
    data_size: int,
    points: list[GPSPoint],
) -> None:
    """Parse GPS9 records (Hero 12+): [lat, lon, alt, speed2d, speed3d, ?, fix, ts_days, ts_secs]."""
    record_size = 9 * 4
    n_samples = data_size // record_size

    for i in range(n_samples):
        off = i * record_size
        if off + record_size > len(payload):
            break
        values = struct.unpack(">9l", payload[off:off + record_size])

        lat = values[0] / 1e7
        lon = values[1] / 1e7
        alt = values[2] / 1e3
        speed = values[3] / 1e3
        fix = values[6]

        if fix < 2:
            continue

        days = values[7]
        secs = values[8] / 1e3
        try:
            ts = datetime(2000, 1, 1, tzinfo=timezone.utc) + timedelta(
                days=days, seconds=secs
            )
        except (ValueError, OverflowError):
            continue

        if abs(lat) > 0.001 and abs(lon) > 0.001:
            points.append(GPSPoint(lat, lon, alt, speed, ts))


def points_to_gpx(points: list[GPSPoint], name: str = "GoPro") -> str:
    """Convert GPS points to a GPX XML string."""
    gpx = gpxpy.gpx.GPX()
    track = gpxpy.gpx.GPXTrack(name=name)
    gpx.tracks.append(track)
    segment = gpxpy.gpx.GPXTrackSegment()
    track.segments.append(segment)

    for pt in points:
        segment.points.append(
            gpxpy.gpx.GPXTrackPoint(
                latitude=pt.latitude,
                longitude=pt.longitude,
                elevation=pt.altitude,
                time=pt.timestamp,
                speed=pt.speed,
            )
        )

    return gpx.to_xml()


def extract_gps(video: Path, output_gpx: Path) -> int:
    """Extract GPS from a GoPro MP4 and write to GPX file.

    Returns the number of GPS points extracted.
    Returns 0 if no GPS data is found (not an error).
    """
    try:
        raw = extract_gpmf_stream(video)
    except RuntimeError:
        return 0

    if not raw:
        return 0

    points = parse_gpmf_gps(raw)
    if not points:
        return 0

    gpx_xml = points_to_gpx(points, name=video.stem)
    output_gpx.parent.mkdir(parents=True, exist_ok=True)
    output_gpx.write_text(gpx_xml)
    return len(points)
