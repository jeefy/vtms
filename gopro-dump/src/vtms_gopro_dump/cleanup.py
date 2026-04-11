"""Delete transferred media from GoPro SD card DCIM folders."""

from __future__ import annotations

from pathlib import Path
from typing import Callable

import click

# Callback signature: (action, filename)
OnCleanupProgress = Callable[[str, str], None]


def cleanup_dcim(
    source: Path,
    file_map: dict[Path, Path],
    *,
    dry_run: bool = False,
    verbose: bool = False,
    on_progress: OnCleanupProgress | None = None,
) -> int:
    """Delete all files in source/DCIM/ that appear in file_map.

    Verifies every file in DCIM is accounted for before deleting any.
    Preserves directory structure.

    Returns the number of files deleted (or that would be deleted in dry-run).
    Raises RuntimeError if any DCIM file is not in file_map.
    """
    dcim = source / "DCIM"
    all_files = sorted(f for f in dcim.rglob("*") if f.is_file())

    missing = [f for f in all_files if f not in file_map]
    if missing:
        names = ", ".join(f.name for f in missing[:5])
        raise RuntimeError(
            f"{len(missing)} file(s) not transferred — aborting cleanup. "
            f"Examples: {names}"
        )

    if dry_run:
        for f in all_files:
            click.echo(f"  would delete: {f.name}")
        return len(all_files)

    count = 0
    for f in all_files:
        f.unlink()
        count += 1
        if on_progress:
            on_progress("delete", f.name)
        if verbose:
            click.echo(f"  delete: {f.name}")

    return count
