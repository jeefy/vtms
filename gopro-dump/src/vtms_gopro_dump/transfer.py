"""Copy files from GoPro SD card to destination storage."""

from __future__ import annotations

import shutil
import time
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Callable

import click

# Callback signature: (action, filename, size, done, total)
OnTransferProgress = Callable[[str, str, int, int, int], None]


@dataclass
class TransferResult:
    """Summary of a transfer operation."""

    copied: int = 0
    skipped: int = 0
    failed: int = 0
    total_bytes: int = 0
    elapsed: float = 0.0
    file_map: dict[Path, Path] = field(default_factory=dict)


def _dest_path_for(file: Path, dest_root: Path) -> Path:
    """Determine destination path based on file modification date."""
    mtime = file.stat().st_mtime
    date_str = datetime.fromtimestamp(mtime).strftime("%Y-%m-%d")
    return dest_root / date_str / file.name


def _suffixed_path(path: Path) -> Path:
    """Find a non-colliding path by adding a numeric suffix."""
    stem = path.stem
    suffix = path.suffix
    parent = path.parent
    n = 1
    while True:
        candidate = parent / f"{stem}_{n}{suffix}"
        if not candidate.exists():
            return candidate
        n += 1


def transfer_files(
    source: Path,
    dest: Path,
    *,
    dry_run: bool = False,
    verbose: bool = False,
    on_progress: OnTransferProgress | None = None,
) -> TransferResult:
    """Copy all files from source/DCIM/ to dest, organized by date.

    Skips files that already exist at the destination with the same size.
    Adds a numeric suffix for same-name files with different sizes.
    """
    start = time.monotonic()
    result = TransferResult()
    dcim = source / "DCIM"

    if not dcim.is_dir():
        result.elapsed = time.monotonic() - start
        return result

    files = sorted(f for f in dcim.rglob("*") if f.is_file())
    total = len(files)

    for idx, src_file in enumerate(files):
        dest_file = _dest_path_for(src_file, dest)
        src_size = src_file.stat().st_size

        if dest_file.exists():
            if dest_file.stat().st_size == src_size:
                result.skipped += 1
                result.file_map[src_file] = dest_file
                if on_progress:
                    on_progress("skip", src_file.name, src_size, idx + 1, total)
                if verbose:
                    click.echo(f"  skip: {src_file.name} (already exists)")
                continue
            dest_file = _suffixed_path(dest_file)

        if dry_run:
            click.echo(f"  would copy: {src_file.name} ({src_size:,} bytes) → {dest_file}")
            result.copied += 1
            result.total_bytes += src_size
            result.file_map[src_file] = dest_file
            if on_progress:
                on_progress("copy", src_file.name, src_size, idx + 1, total)
            continue

        dest_file.parent.mkdir(parents=True, exist_ok=True)
        try:
            shutil.copy2(src_file, dest_file)
            result.copied += 1
            result.total_bytes += src_size
            result.file_map[src_file] = dest_file
            if on_progress:
                on_progress("copy", src_file.name, src_size, idx + 1, total)
            if verbose:
                click.echo(f"  copy: {src_file.name} ({src_size:,} bytes)")
        except OSError as exc:
            result.failed += 1
            click.echo(f"  FAIL: {src_file.name}: {exc}", err=True)

    result.elapsed = time.monotonic() - start
    return result
