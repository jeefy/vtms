"""CLI entry point for vtms-gopro-dump using Click."""

from __future__ import annotations

from pathlib import Path

import click

from . import __version__
from .cleanup import cleanup_dcim
from .discover import find_gopro_mount
from .preprocess import preprocess_directory
from .progress import ProgressReporter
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
@click.option("--json-progress", is_flag=True, hidden=True, help="Emit JSON progress to stdout.")
def main(source: Path | None, dest: Path, no_delete: bool, dry_run: bool, verbose: bool, json_progress: bool) -> None:
    """Dump GoPro SD card footage to attached storage and clear the card."""
    reporter: ProgressReporter | None = None
    if json_progress:
        reporter = ProgressReporter()

    if source is None:
        source = find_gopro_mount()

    if not json_progress:
        click.echo(f"Source: {source}")
        click.echo(f"Dest:   {dest}")

        if dry_run:
            click.echo("(dry run — no files will be modified)\n")

    # Step 1: Copy files from SD card
    if not json_progress:
        click.echo("\n── Transfer ──")

    if reporter:
        reporter.stage("transfer", "Starting transfer")

        def on_transfer_progress(action: str, filename: str, size: int, done: int, total: int) -> None:
            reporter.file(action, filename, size, done=done, total=total)

        result = transfer_files(source, dest, dry_run=dry_run, verbose=verbose, on_progress=on_transfer_progress)
        reporter.stage_done(
            "transfer",
            copied=result.copied,
            skipped=result.skipped,
            failed=result.failed,
            bytes=result.total_bytes,
            elapsed=result.elapsed,
        )
    else:
        result = transfer_files(source, dest, dry_run=dry_run, verbose=verbose)

    if not json_progress:
        click.echo(f"Copied: {result.copied}  Skipped: {result.skipped}  Failed: {result.failed}")
        click.echo(f"Size: {_format_size(result.total_bytes)}  Time: {result.elapsed:.1f}s")

    if result.failed > 0:
        if reporter:
            reporter.error("transfer", "Some files failed to copy")
        if not json_progress:
            click.echo("\nSome files failed to copy — skipping preprocessing and card cleanup.", err=True)
        raise SystemExit(1)

    # Step 2: Pre-process (merge chapters, extract GPS, remove sidecars)
    if not json_progress:
        click.echo("\n── Pre-process ──")

    if reporter:
        reporter.stage("preprocess", "Starting preprocessing")

    # Find all date directories that have files
    date_dirs = sorted(d for d in dest.iterdir() if d.is_dir()) if dest.exists() else []

    pp_total_merged = 0
    pp_total_gps = 0
    pp_total_gps_points = 0
    pp_total_sidecars = 0

    if reporter:
        def on_preprocess_progress(event_type: str, *args: object) -> None:
            if event_type == "merge":
                reporter.merge(list(args[0]), str(args[1]))  # type: ignore[arg-type]
            elif event_type == "gps":
                reporter.gps(str(args[0]), int(args[1]), str(args[2]))

    for date_dir in date_dirs:
        pp = preprocess_directory(
            date_dir,
            dry_run=dry_run,
            verbose=verbose,
            on_progress=on_preprocess_progress if reporter else None,
        )
        pp_total_merged += pp.recordings_merged
        pp_total_gps += pp.gps_extracted
        pp_total_gps_points += pp.gps_points
        pp_total_sidecars += pp.sidecars_removed

    if reporter:
        reporter.stage_done(
            "preprocess",
            recordings=pp_total_merged,
            gps_tracks=pp_total_gps,
            gps_points=pp_total_gps_points,
            sidecars_removed=pp_total_sidecars,
        )

    if not json_progress:
        click.echo(f"Recordings: {pp_total_merged}  GPS tracks: {pp_total_gps} ({pp_total_gps_points} points)")
        if pp_total_sidecars > 0:
            click.echo(f"Sidecars removed: {pp_total_sidecars}")

    # Step 3: Clear SD card
    if no_delete or dry_run:
        if dry_run and not no_delete:
            if not json_progress:
                click.echo("\n── Cleanup (dry run) ──")
            cleanup_dcim(source, result.file_map, dry_run=True, verbose=verbose)
        if reporter:
            reporter.done("GoPro dump complete")
        return

    if not json_progress:
        click.echo("\n── Cleanup ──")

    if reporter:
        reporter.stage("cleanup", "Starting cleanup")

        def on_cleanup_progress(action: str, filename: str) -> None:
            reporter.file(action, filename, 0, done=0, total=0)

        deleted = cleanup_dcim(source, result.file_map, verbose=verbose, on_progress=on_cleanup_progress)
        reporter.stage_done("cleanup", deleted=deleted)
        reporter.done("GoPro dump complete")
    else:
        deleted = cleanup_dcim(source, result.file_map, verbose=verbose)

    if not json_progress:
        click.echo(f"Cleared {deleted} files from DCIM/")
        click.echo("Card is ready for use.")
