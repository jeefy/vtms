"""Auto-detect a mounted GoPro SD card."""

from __future__ import annotations

from pathlib import Path

import click

DEFAULT_SEARCH_DIRS = [
    Path("/media"),
    Path("/mnt"),
    Path("/run/media"),
]


def is_gopro_card(path: Path) -> bool:
    """Check if a directory looks like a GoPro SD card mount.

    GoPro cards have a DCIM/ directory plus either a MISC/ directory
    or a Get_started_with_GoPro.url file.
    """
    if not (path / "DCIM").is_dir():
        return False
    return (path / "MISC").is_dir() or (path / "Get_started_with_GoPro.url").exists()


def find_gopro_mount(search_dirs: list[Path] | None = None) -> Path:
    """Scan mount points for a GoPro SD card.

    Looks one level deep inside each search directory for a directory
    that passes is_gopro_card().

    Returns the mount point Path.
    Raises click.UsageError if zero or multiple cards are found.
    """
    dirs = search_dirs if search_dirs is not None else DEFAULT_SEARCH_DIRS
    found: list[Path] = []

    for search_dir in dirs:
        if not search_dir.is_dir():
            continue
        for child in sorted(search_dir.iterdir()):
            if child.is_dir() and is_gopro_card(child):
                found.append(child)

    if len(found) == 0:
        searched = ", ".join(str(d) for d in dirs)
        raise click.UsageError(
            f"No GoPro SD card found. Searched: {searched}\n"
            "Use --source to specify the mount point manually."
        )

    if len(found) > 1:
        cards = ", ".join(str(p) for p in found)
        raise click.UsageError(
            f"Multiple GoPro SD cards found: {cards}\n"
            "Use --source to specify which one to use."
        )

    return found[0]
