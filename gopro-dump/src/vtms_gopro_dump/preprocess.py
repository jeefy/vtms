"""Pre-process GoPro footage: merge chapters, extract GPS, remove sidecars."""

from __future__ import annotations

import re
import subprocess
import tempfile
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Callable

import click

from .gps import extract_gps

# Callback signature: (event_type, *args) — see preprocess_directory for usage
OnPreprocessProgress = Callable[..., None]

# GoPro naming: GH010078.MP4 or GX010078.MP4
# First 2 chars = mode (GH=H.264, GX=HEVC, GL=Lite)
# Next 2 chars = chapter number (01, 02, ...)
# Last 4 chars = recording ID
GOPRO_CHAPTER_RE = re.compile(
    r"^(?P<mode>G[HXL])(?P<chapter>\d{2})(?P<id>\d{4})\.(?P<ext>MP4|mp4)$"
)

SIDECAR_EXTENSIONS = {".lrv", ".thm"}


@dataclass
class PreprocessResult:
    """Summary of preprocessing operations."""

    recordings_merged: int = 0
    gps_extracted: int = 0
    gps_points: int = 0
    sidecars_removed: int = 0
    output_files: list[Path] = field(default_factory=list)


def group_recordings(directory: Path) -> dict[str, list[Path]]:
    """Group GoPro MP4 files by recording ID.

    Returns a dict mapping recording_id -> sorted list of chapter paths.
    Non-GoPro files are returned under a special key with just that file.
    """
    groups: dict[str, list[Path]] = {}

    for f in sorted(directory.iterdir()):
        if not f.is_file():
            continue
        if f.suffix.lower() in SIDECAR_EXTENSIONS:
            continue

        m = GOPRO_CHAPTER_RE.match(f.name)
        if m:
            key = f"{m.group('mode')}_{m.group('id')}"
            groups.setdefault(key, []).append(f)
        elif f.suffix.lower() == ".mp4":
            # Non-GoPro MP4 — treat as single-chapter recording
            groups[f"other_{f.stem}"] = [f]

    # Sort chapters within each recording
    for chapters in groups.values():
        chapters.sort()

    return groups


def _timestamp_name(first_chapter: Path) -> str:
    """Generate a timestamp-based filename from a file's mtime."""
    mtime = first_chapter.stat().st_mtime
    return datetime.fromtimestamp(mtime).strftime("%Y-%m-%d_%H-%M-%S")


def merge_chapters(chapters: list[Path], output: Path) -> None:
    """Merge GoPro chapter files using FFmpeg lossless concat.

    Maps only video and audio streams — GoPro data streams (GPMF, fdsc,
    timecode) are skipped to avoid concat errors. GPS telemetry is
    extracted separately via extract_gps().
    """
    if len(chapters) == 1:
        # Single chapter — just rename
        chapters[0].rename(output)
        return

    with tempfile.NamedTemporaryFile(
        mode="w", suffix=".txt", delete=False
    ) as f:
        for ch in chapters:
            # Escape single quotes in paths for ffmpeg concat
            escaped = str(ch).replace("'", "'\\''")
            f.write(f"file '{escaped}'\n")
        concat_list = Path(f.name)

    try:
        result = subprocess.run(
            [
                "ffmpeg", "-v", "warning",
                "-f", "concat", "-safe", "0",
                "-i", str(concat_list),
                "-c", "copy",
                "-map", "0:v", "-map", "0:a?",
                str(output),
            ],
            capture_output=True,
            text=True,
        )
        if result.returncode != 0:
            raise RuntimeError(
                f"FFmpeg merge failed: {result.stderr}"
            )
        # Remove original chapter files after successful merge
        for ch in chapters:
            ch.unlink()
    finally:
        concat_list.unlink(missing_ok=True)


def remove_sidecars(directory: Path, *, dry_run: bool = False, verbose: bool = False) -> int:
    """Remove .LRV and .THM sidecar files from a directory."""
    count = 0
    for f in sorted(directory.iterdir()):
        if f.is_file() and f.suffix.lower() in SIDECAR_EXTENSIONS:
            if dry_run:
                click.echo(f"  would remove sidecar: {f.name}")
            else:
                f.unlink()
                if verbose:
                    click.echo(f"  removed sidecar: {f.name}")
            count += 1
    return count


def preprocess_directory(
    directory: Path,
    *,
    dry_run: bool = False,
    verbose: bool = False,
    on_progress: OnPreprocessProgress | None = None,
) -> PreprocessResult:
    """Pre-process all GoPro footage in a directory.

    1. Remove .LRV and .THM sidecar files
    2. Group MP4 chapters by recording ID
    3. Merge multi-chapter recordings (FFmpeg lossless concat)
    4. Rename to timestamp-based filenames
    5. Extract GPS telemetry to .gpx files
    """
    result = PreprocessResult()

    # Step 1: Remove sidecars
    result.sidecars_removed = remove_sidecars(
        directory, dry_run=dry_run, verbose=verbose
    )

    # Step 2: Group chapters
    groups = group_recordings(directory)

    if not groups:
        return result

    for rec_id, chapters in groups.items():
        ts_name = _timestamp_name(chapters[0])
        output_mp4 = directory / f"{ts_name}.mp4"

        # Avoid name collisions
        if output_mp4.exists():
            n = 1
            while output_mp4.exists():
                output_mp4 = directory / f"{ts_name}_{n}.mp4"
                n += 1

        if dry_run:
            if len(chapters) > 1:
                names = ", ".join(c.name for c in chapters)
                click.echo(f"  would merge: {names} → {output_mp4.name}")
            else:
                click.echo(f"  would rename: {chapters[0].name} → {output_mp4.name}")
            click.echo(f"  would extract GPS: {output_mp4.stem}.gpx")
            result.recordings_merged += 1
            result.gps_extracted += 1
            result.output_files.append(output_mp4)
            if on_progress:
                on_progress("merge", [c.name for c in chapters], output_mp4.name)
            continue

        # Step 3: Merge (or rename for single chapters)
        try:
            merge_chapters(chapters, output_mp4)
            result.recordings_merged += 1
            result.output_files.append(output_mp4)
            if on_progress:
                on_progress("merge", [c.name for c in chapters], output_mp4.name)
            if verbose:
                if len(chapters) > 1:
                    click.echo(f"  merged {len(chapters)} chapters → {output_mp4.name}")
                else:
                    click.echo(f"  renamed → {output_mp4.name}")
        except RuntimeError as exc:
            click.echo(f"  FAIL merge {rec_id}: {exc}", err=True)
            continue

        # Step 4: Extract GPS
        gpx_path = output_mp4.with_suffix(".gpx")
        n_points = extract_gps(output_mp4, gpx_path)
        if n_points > 0:
            result.gps_extracted += 1
            result.gps_points += n_points
            if on_progress:
                on_progress("gps", output_mp4.name, n_points, gpx_path.name)
            if verbose:
                click.echo(f"  GPS: {n_points} points → {gpx_path.name}")
        elif verbose:
            click.echo(f"  GPS: no data found in {output_mp4.name}")

    return result
