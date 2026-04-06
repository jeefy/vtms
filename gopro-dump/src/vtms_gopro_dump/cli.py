"""CLI entry point for vtms-gopro-dump using Click."""

from __future__ import annotations

from pathlib import Path

import click

from . import __version__
from .cleanup import cleanup_dcim
from .discover import find_gopro_mount
from .transfer import transfer_files


def _format_size(nbytes: int | float) -> str:
    """Format byte count as human-readable string."""
    for unit in ("B", "KB", "MB", "GB"):
        if nbytes < 1024:
            return f"{nbytes:.1f} {unit}"
        nbytes /= 1024
    return f"{nbytes:.1f} TB"


@click.command()
@click.version_option(__version__, prog_name="vtms-gopro-dump")
@click.option("--source", type=click.Path(exists=True, path_type=Path), default=None, help="Mount point of GoPro SD card (default: auto-detect).")
@click.option("--dest", type=click.Path(path_type=Path), default=Path("/mnt/footage"), help="Destination directory.", show_default=True)
@click.option("--no-delete", is_flag=True, help="Copy files but don't clear the card afterward.")
@click.option("--dry-run", is_flag=True, help="Show what would be copied/deleted without doing it.")
@click.option("-v", "--verbose", is_flag=True, help="Verbose output.")
def main(source: Path | None, dest: Path, no_delete: bool, dry_run: bool, verbose: bool) -> None:
    """Dump GoPro SD card footage to attached storage and clear the card."""
    if source is None:
        source = find_gopro_mount()

    click.echo(f"Source: {source}")
    click.echo(f"Dest:   {dest}")

    if dry_run:
        click.echo("(dry run — no files will be modified)\n")

    result = transfer_files(source, dest, dry_run=dry_run, verbose=verbose)

    click.echo(f"\nCopied: {result.copied}  Skipped: {result.skipped}  Failed: {result.failed}")
    click.echo(f"Size: {_format_size(result.total_bytes)}  Time: {result.elapsed:.1f}s")

    if result.failed > 0:
        click.echo("\nSome files failed to copy — skipping card cleanup.", err=True)
        raise SystemExit(1)

    if no_delete or dry_run:
        if dry_run and not no_delete:
            cleanup_dcim(source, result.file_map, dry_run=True, verbose=verbose)
        return

    deleted = cleanup_dcim(source, result.file_map, verbose=verbose)
    click.echo(f"\nCleared {deleted} files from DCIM/")
    click.echo("Card is ready for use.")
