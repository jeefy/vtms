# GoPro SD Card Dump Tool — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Create a `gopro-dump/` CLI tool that copies GoPro footage from an SD card to attached storage and clears the card.

**Architecture:** Single Click CLI command that discovers a GoPro SD card mount, copies DCIM contents to date-organized directories on attached storage, and deletes the originals after verified transfer. Follows the existing `sdr/` Python subproject pattern (uv, Click, ruff, pytest).

**Tech Stack:** Python 3.10+, Click, shutil, uv, ruff, pytest

---

### Task 1: Project Scaffold

**Goal:** Create the `gopro-dump/` directory structure with pyproject.toml, empty modules, and Makefile targets so `make gopro-dump-test` and `make gopro-dump-lint` work (with zero tests passing).

**Files:**
- Create: `gopro-dump/pyproject.toml`
- Create: `gopro-dump/src/vtms_gopro_dump/__init__.py`
- Create: `gopro-dump/src/vtms_gopro_dump/__main__.py`
- Create: `gopro-dump/src/vtms_gopro_dump/cli.py`
- Create: `gopro-dump/src/vtms_gopro_dump/discover.py`
- Create: `gopro-dump/src/vtms_gopro_dump/transfer.py`
- Create: `gopro-dump/src/vtms_gopro_dump/cleanup.py`
- Create: `gopro-dump/tests/__init__.py`
- Create: `gopro-dump/tests/conftest.py`
- Modify: `Makefile` (add gopro-dump targets after lemons block, update `test`, `lint`, `ci` aggregates)
- Modify: `.gitea/workflows/pipeline.yml` (add gopro-dump to python CI job)

**Acceptance Criteria:**
- [ ] `cd gopro-dump && uv sync` installs without errors
- [ ] `make gopro-dump-lint` passes (ruff finds no issues)
- [ ] `make gopro-dump-test` runs pytest (0 tests collected, exit 5 is OK for now)
- [ ] `vtms-gopro-dump --help` prints usage

**Verify:** `cd gopro-dump && uv sync && uv run vtms-gopro-dump --help` → shows Click help text

**Steps:**

- [ ] **Step 1: Create pyproject.toml**

```toml
# gopro-dump/pyproject.toml
[build-system]
requires = ["setuptools>=68.0", "setuptools-scm>=8.0"]
build-backend = "setuptools.build_meta"

[project]
name = "vtms-gopro-dump"
version = "0.1.0"
description = "Dump GoPro SD card footage to attached storage"
requires-python = ">=3.10"
license = {text = "MIT"}
dependencies = [
    "click>=8.1.0",
]

[dependency-groups]
dev = [
    "pytest>=7.0",
    "ruff>=0.8",
]

[project.scripts]
vtms-gopro-dump = "vtms_gopro_dump.cli:main"

[tool.setuptools.packages.find]
where = ["src"]

[tool.uv]
python-preference = "system"
default-groups = ["dev"]

[tool.pytest.ini_options]
testpaths = ["tests"]
timeout = 30
```

- [ ] **Step 2: Create source modules**

```python
# gopro-dump/src/vtms_gopro_dump/__init__.py
"""vtms-gopro-dump: Dump GoPro SD card footage to attached storage."""

__version__ = "0.1.0"

__all__ = [
    "__version__",
]
```

```python
# gopro-dump/src/vtms_gopro_dump/__main__.py
"""Allow running as `python -m vtms_gopro_dump`."""

from .cli import main

main()
```

```python
# gopro-dump/src/vtms_gopro_dump/cli.py
"""CLI entry point for vtms-gopro-dump using Click."""

from __future__ import annotations

import click

from . import __version__


@click.command()
@click.version_option(__version__, prog_name="vtms-gopro-dump")
@click.option("--source", type=click.Path(exists=True), default=None, help="Mount point of GoPro SD card (default: auto-detect).")
@click.option("--dest", type=click.Path(), default="/mnt/footage", help="Destination directory.", show_default=True)
@click.option("--no-delete", is_flag=True, help="Copy files but don't clear the card afterward.")
@click.option("--dry-run", is_flag=True, help="Show what would be copied/deleted without doing it.")
@click.option("-v", "--verbose", is_flag=True, help="Verbose output.")
def main(source: str | None, dest: str, no_delete: bool, dry_run: bool, verbose: bool) -> None:
    """Dump GoPro SD card footage to attached storage and clear the card."""
    click.echo("Not yet implemented.")
    raise SystemExit(1)
```

```python
# gopro-dump/src/vtms_gopro_dump/discover.py
"""Auto-detect a mounted GoPro SD card."""

from __future__ import annotations
```

```python
# gopro-dump/src/vtms_gopro_dump/transfer.py
"""Copy files from GoPro SD card to destination storage."""

from __future__ import annotations
```

```python
# gopro-dump/src/vtms_gopro_dump/cleanup.py
"""Delete transferred media from GoPro SD card DCIM folders."""

from __future__ import annotations
```

- [ ] **Step 3: Create test scaffolding**

```python
# gopro-dump/tests/__init__.py
```

```python
# gopro-dump/tests/conftest.py
"""Shared test fixtures for vtms-gopro-dump tests."""

import pytest


@pytest.fixture(autouse=True)
def _no_stray_files(tmp_path, monkeypatch):
    """Prevent tests from creating files in the project directory."""
    monkeypatch.chdir(tmp_path)
```

- [ ] **Step 4: Add Makefile targets**

Add after the lemons block (line 74) in the root `Makefile`:

```makefile
# ── Python (gopro-dump) ──────────────────────────────────
.PHONY: gopro-dump-install gopro-dump-test gopro-dump-lint gopro-dump-format gopro-dump-run

gopro-dump-install:
	cd gopro-dump && uv sync

gopro-dump-test:
	cd gopro-dump && uv run pytest tests/ -v

gopro-dump-lint:
	cd gopro-dump && uv run ruff check src/ tests/

gopro-dump-format:
	cd gopro-dump && uv run ruff format src/ tests/

gopro-dump-run:
	cd gopro-dump && uv run vtms-gopro-dump --help
```

Update aggregate targets:

```makefile
# Change line 143:
ci: ci-client ci-sdr ci-node ci-gopro-dump ingest-test web-test server-test
# Add:
ci-gopro-dump: gopro-dump-lint gopro-dump-test

# Change line 145:
test: client-test sdr-test esp32-test ota-test ingest-test web-test server-test lemons-test gopro-dump-test

# Change line 146:
lint: client-lint sdr-lint ingest-lint lemons-lint gopro-dump-lint
```

- [ ] **Step 5: Add to CI pipeline**

In `.gitea/workflows/pipeline.yml`, add gopro-dump steps to the `python` job after the lemons block (after line 106):

```yaml
      - name: "gopro-dump: install"
        run: uv sync
        working-directory: gopro-dump
        timeout-minutes: 5

      - name: "gopro-dump: lint"
        run: uv run ruff check src/ tests/
        working-directory: gopro-dump

      - name: "gopro-dump: test"
        run: uv run pytest tests/ -v
        working-directory: gopro-dump
        timeout-minutes: 5
```

Update the uv cache key to include gopro-dump:

```yaml
          key: uv-python-${{ hashFiles('client/uv.lock', 'ingest/uv.lock', 'lemons/uv.lock', 'gopro-dump/uv.lock') }}
```

- [ ] **Step 6: uv sync and verify**

Run: `cd gopro-dump && uv sync`
Run: `cd gopro-dump && uv run vtms-gopro-dump --help`
Expected: Click help output with --source, --dest, --no-delete, --dry-run, --verbose options

- [ ] **Step 7: Commit**

```bash
git add gopro-dump/ Makefile .gitea/workflows/pipeline.yml
git commit -m "feat(gopro-dump): scaffold project with CLI, Makefile, and CI"
```

---

### Task 2: SD Card Discovery

**Goal:** Implement `discover.py` — find a mounted GoPro SD card by scanning mount points for DCIM + GoPro markers.

**Files:**
- Modify: `gopro-dump/src/vtms_gopro_dump/discover.py`
- Create: `gopro-dump/tests/test_discover.py`

**Acceptance Criteria:**
- [ ] `find_gopro_mount()` returns the mount point Path when exactly one GoPro card is found
- [ ] Raises `click.UsageError` with helpful message when zero or multiple cards found
- [ ] Detects GoPro by: has `DCIM/` dir AND (`MISC/` dir OR `Get_started_with_GoPro.url` file)

**Verify:** `cd gopro-dump && uv run pytest tests/test_discover.py -v` → all pass

**Steps:**

- [ ] **Step 1: Write tests**

```python
# gopro-dump/tests/test_discover.py
"""Tests for GoPro SD card auto-detection."""

from pathlib import Path

import click
import pytest

from vtms_gopro_dump.discover import find_gopro_mount, is_gopro_card


class TestIsGoProCard:
    """Test GoPro card identification heuristics."""

    def test_card_with_dcim_and_misc(self, tmp_path):
        (tmp_path / "DCIM" / "100GOPRO").mkdir(parents=True)
        (tmp_path / "MISC").mkdir()
        assert is_gopro_card(tmp_path) is True

    def test_card_with_dcim_and_get_started(self, tmp_path):
        (tmp_path / "DCIM" / "100GOPRO").mkdir(parents=True)
        (tmp_path / "Get_started_with_GoPro.url").touch()
        assert is_gopro_card(tmp_path) is True

    def test_card_with_dcim_only_not_gopro(self, tmp_path):
        (tmp_path / "DCIM").mkdir()
        assert is_gopro_card(tmp_path) is False

    def test_empty_dir_not_gopro(self, tmp_path):
        assert is_gopro_card(tmp_path) is False


class TestFindGoProMount:
    """Test mount point scanning logic."""

    def test_finds_single_gopro(self, tmp_path):
        card = tmp_path / "media" / "GOPRO"
        (card / "DCIM" / "100GOPRO").mkdir(parents=True)
        (card / "MISC").mkdir()

        result = find_gopro_mount(search_dirs=[tmp_path / "media"])
        assert result == card

    def test_raises_when_no_card_found(self, tmp_path):
        empty = tmp_path / "media"
        empty.mkdir()

        with pytest.raises(click.UsageError, match="No GoPro SD card found"):
            find_gopro_mount(search_dirs=[empty])

    def test_raises_when_multiple_cards(self, tmp_path):
        for name in ("GOPRO1", "GOPRO2"):
            card = tmp_path / "media" / name
            (card / "DCIM" / "100GOPRO").mkdir(parents=True)
            (card / "MISC").mkdir()

        with pytest.raises(click.UsageError, match="Multiple GoPro"):
            find_gopro_mount(search_dirs=[tmp_path / "media"])
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd gopro-dump && uv run pytest tests/test_discover.py -v`
Expected: FAIL (ImportError — functions not defined)

- [ ] **Step 3: Implement discover.py**

```python
# gopro-dump/src/vtms_gopro_dump/discover.py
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
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd gopro-dump && uv run pytest tests/test_discover.py -v`
Expected: 6 passed

- [ ] **Step 5: Lint and commit**

Run: `cd gopro-dump && uv run ruff check src/ tests/`
Expected: no issues

```bash
git add gopro-dump/src/vtms_gopro_dump/discover.py gopro-dump/tests/test_discover.py
git commit -m "feat(gopro-dump): add SD card auto-detection"
```

---

### Task 3: File Transfer

**Goal:** Implement `transfer.py` — copy DCIM files to date-organized destination directories with duplicate detection.

**Files:**
- Modify: `gopro-dump/src/vtms_gopro_dump/transfer.py`
- Create: `gopro-dump/tests/test_transfer.py`

**Acceptance Criteria:**
- [ ] Recursively discovers all files under `source/DCIM/`
- [ ] Copies to `dest/YYYY-MM-DD/filename` based on file mtime
- [ ] Skips files that already exist at destination with same size
- [ ] Adds numeric suffix when same name exists with different size
- [ ] Returns a `TransferResult` with counts (copied, skipped, failed) and file map
- [ ] Dry-run mode logs actions without copying

**Verify:** `cd gopro-dump && uv run pytest tests/test_transfer.py -v` → all pass

**Steps:**

- [ ] **Step 1: Write tests**

```python
# gopro-dump/tests/test_transfer.py
"""Tests for file transfer logic."""

from datetime import datetime
from pathlib import Path
import os
import time

import pytest

from vtms_gopro_dump.transfer import transfer_files, TransferResult


def _make_gopro_file(path: Path, content: bytes = b"fake video data") -> None:
    """Create a fake GoPro file with specific content."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(content)


class TestTransferFiles:
    """Test file transfer logic."""

    def test_copies_files_to_date_dirs(self, tmp_path):
        source = tmp_path / "sdcard"
        dest = tmp_path / "footage"
        _make_gopro_file(source / "DCIM" / "100GOPRO" / "GX010001.MP4")

        result = transfer_files(source, dest)

        assert result.copied == 1
        assert result.skipped == 0
        assert result.failed == 0
        # File should be in a date-named subdirectory
        date_dirs = list(dest.iterdir())
        assert len(date_dirs) == 1
        assert (date_dirs[0] / "GX010001.MP4").exists()

    def test_skips_existing_same_size(self, tmp_path):
        source = tmp_path / "sdcard"
        dest = tmp_path / "footage"
        content = b"fake video data"
        _make_gopro_file(source / "DCIM" / "100GOPRO" / "GX010001.MP4", content)

        # Pre-populate destination
        mtime = os.path.getmtime(source / "DCIM" / "100GOPRO" / "GX010001.MP4")
        date_str = datetime.fromtimestamp(mtime).strftime("%Y-%m-%d")
        dest_file = dest / date_str / "GX010001.MP4"
        dest_file.parent.mkdir(parents=True)
        dest_file.write_bytes(content)

        result = transfer_files(source, dest)

        assert result.copied == 0
        assert result.skipped == 1

    def test_suffixes_on_size_mismatch(self, tmp_path):
        source = tmp_path / "sdcard"
        dest = tmp_path / "footage"
        _make_gopro_file(source / "DCIM" / "100GOPRO" / "GX010001.MP4", b"new content")

        # Pre-populate with different-sized file
        mtime = os.path.getmtime(source / "DCIM" / "100GOPRO" / "GX010001.MP4")
        date_str = datetime.fromtimestamp(mtime).strftime("%Y-%m-%d")
        dest_file = dest / date_str / "GX010001.MP4"
        dest_file.parent.mkdir(parents=True)
        dest_file.write_bytes(b"old content that is different")

        result = transfer_files(source, dest)

        assert result.copied == 1
        assert (dest / date_str / "GX010001_1.MP4").exists()

    def test_multiple_folders(self, tmp_path):
        source = tmp_path / "sdcard"
        dest = tmp_path / "footage"
        _make_gopro_file(source / "DCIM" / "100GOPRO" / "GX010001.MP4")
        _make_gopro_file(source / "DCIM" / "101GOPRO" / "GX020001.MP4")

        result = transfer_files(source, dest)

        assert result.copied == 2

    def test_dry_run_copies_nothing(self, tmp_path):
        source = tmp_path / "sdcard"
        dest = tmp_path / "footage"
        _make_gopro_file(source / "DCIM" / "100GOPRO" / "GX010001.MP4")

        result = transfer_files(source, dest, dry_run=True)

        assert result.copied == 1
        assert not dest.exists()

    def test_empty_dcim(self, tmp_path):
        source = tmp_path / "sdcard"
        dest = tmp_path / "footage"
        (source / "DCIM" / "100GOPRO").mkdir(parents=True)

        result = transfer_files(source, dest)

        assert result.copied == 0
        assert result.skipped == 0

    def test_transfer_result_has_file_map(self, tmp_path):
        source = tmp_path / "sdcard"
        dest = tmp_path / "footage"
        src_file = source / "DCIM" / "100GOPRO" / "GX010001.MP4"
        _make_gopro_file(src_file)

        result = transfer_files(source, dest)

        assert src_file in result.file_map
        assert result.file_map[src_file].exists()
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd gopro-dump && uv run pytest tests/test_transfer.py -v`
Expected: FAIL (ImportError)

- [ ] **Step 3: Implement transfer.py**

```python
# gopro-dump/src/vtms_gopro_dump/transfer.py
"""Copy files from GoPro SD card to destination storage."""

from __future__ import annotations

import shutil
import time
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

import click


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

    for src_file in files:
        dest_file = _dest_path_for(src_file, dest)
        src_size = src_file.stat().st_size

        if dest_file.exists():
            if dest_file.stat().st_size == src_size:
                result.skipped += 1
                result.file_map[src_file] = dest_file
                if verbose:
                    click.echo(f"  skip: {src_file.name} (already exists)")
                continue
            dest_file = _suffixed_path(dest_file)

        if dry_run:
            click.echo(f"  would copy: {src_file.name} ({src_size:,} bytes) → {dest_file}")
            result.copied += 1
            result.total_bytes += src_size
            result.file_map[src_file] = dest_file
            continue

        dest_file.parent.mkdir(parents=True, exist_ok=True)
        try:
            shutil.copy2(src_file, dest_file)
            result.copied += 1
            result.total_bytes += src_size
            result.file_map[src_file] = dest_file
            if verbose:
                click.echo(f"  copy: {src_file.name} ({src_size:,} bytes)")
        except OSError as exc:
            result.failed += 1
            click.echo(f"  FAIL: {src_file.name}: {exc}", err=True)

    result.elapsed = time.monotonic() - start
    return result
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd gopro-dump && uv run pytest tests/test_transfer.py -v`
Expected: 7 passed

- [ ] **Step 5: Lint and commit**

Run: `cd gopro-dump && uv run ruff check src/ tests/`

```bash
git add gopro-dump/src/vtms_gopro_dump/transfer.py gopro-dump/tests/test_transfer.py
git commit -m "feat(gopro-dump): add file transfer with duplicate detection"
```

---

### Task 4: Cleanup Logic

**Goal:** Implement `cleanup.py` — delete DCIM media after verifying all files were transferred.

**Files:**
- Modify: `gopro-dump/src/vtms_gopro_dump/cleanup.py`
- Create: `gopro-dump/tests/test_cleanup.py`

**Acceptance Criteria:**
- [ ] Deletes all files inside DCIM subdirectories
- [ ] Preserves the directory structure (empty `100GOPRO/` etc. remain)
- [ ] Refuses to delete if any file is not accounted for in the transfer file_map
- [ ] Dry-run mode logs without deleting
- [ ] Returns count of deleted files

**Verify:** `cd gopro-dump && uv run pytest tests/test_cleanup.py -v` → all pass

**Steps:**

- [ ] **Step 1: Write tests**

```python
# gopro-dump/tests/test_cleanup.py
"""Tests for DCIM cleanup logic."""

from pathlib import Path

import pytest

from vtms_gopro_dump.cleanup import cleanup_dcim


def _populate_dcim(source: Path) -> list[Path]:
    """Create a fake DCIM structure and return the file paths."""
    files = []
    for name in ("GX010001.MP4", "GX010001.THM", "GX010001.LRV"):
        f = source / "DCIM" / "100GOPRO" / name
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(b"data")
        files.append(f)
    return files


class TestCleanupDcim:
    """Test DCIM cleanup logic."""

    def test_deletes_all_transferred_files(self, tmp_path):
        source = tmp_path / "sdcard"
        files = _populate_dcim(source)
        # Build a file_map as if all files were transferred
        file_map = {f: tmp_path / "dest" / f.name for f in files}

        count = cleanup_dcim(source, file_map)

        assert count == 3
        # Files gone, directories remain
        assert not any(f.exists() for f in files)
        assert (source / "DCIM" / "100GOPRO").is_dir()

    def test_aborts_if_untransferred_file(self, tmp_path):
        source = tmp_path / "sdcard"
        files = _populate_dcim(source)
        # Only map 2 of 3 files
        file_map = {f: tmp_path / "dest" / f.name for f in files[:2]}

        with pytest.raises(RuntimeError, match="1 file.*not transferred"):
            cleanup_dcim(source, file_map)

        # Nothing should have been deleted
        assert all(f.exists() for f in files)

    def test_preserves_directory_structure(self, tmp_path):
        source = tmp_path / "sdcard"
        files = _populate_dcim(source)
        # Add a second folder
        f2 = source / "DCIM" / "101GOPRO" / "GX020001.MP4"
        f2.parent.mkdir(parents=True)
        f2.write_bytes(b"data")
        files.append(f2)

        file_map = {f: tmp_path / "dest" / f.name for f in files}
        cleanup_dcim(source, file_map)

        assert (source / "DCIM" / "100GOPRO").is_dir()
        assert (source / "DCIM" / "101GOPRO").is_dir()

    def test_dry_run_deletes_nothing(self, tmp_path):
        source = tmp_path / "sdcard"
        files = _populate_dcim(source)
        file_map = {f: tmp_path / "dest" / f.name for f in files}

        count = cleanup_dcim(source, file_map, dry_run=True)

        assert count == 3
        assert all(f.exists() for f in files)
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd gopro-dump && uv run pytest tests/test_cleanup.py -v`
Expected: FAIL (ImportError)

- [ ] **Step 3: Implement cleanup.py**

```python
# gopro-dump/src/vtms_gopro_dump/cleanup.py
"""Delete transferred media from GoPro SD card DCIM folders."""

from __future__ import annotations

from pathlib import Path

import click


def cleanup_dcim(
    source: Path,
    file_map: dict[Path, Path],
    *,
    dry_run: bool = False,
    verbose: bool = False,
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
        if verbose:
            click.echo(f"  delete: {f.name}")

    return count
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd gopro-dump && uv run pytest tests/test_cleanup.py -v`
Expected: 4 passed

- [ ] **Step 5: Lint and commit**

Run: `cd gopro-dump && uv run ruff check src/ tests/`

```bash
git add gopro-dump/src/vtms_gopro_dump/cleanup.py gopro-dump/tests/test_cleanup.py
git commit -m "feat(gopro-dump): add DCIM cleanup with safety verification"
```

---

### Task 5: Wire CLI Together

**Goal:** Connect discover, transfer, and cleanup in the CLI entry point so `vtms-gopro-dump` performs the full workflow.

**Files:**
- Modify: `gopro-dump/src/vtms_gopro_dump/cli.py`
- Create: `gopro-dump/tests/test_cli.py`

**Acceptance Criteria:**
- [ ] Full workflow: discover → transfer → cleanup (when no `--no-delete`)
- [ ] `--source` skips auto-detection
- [ ] `--no-delete` skips cleanup
- [ ] `--dry-run` passes through to transfer and cleanup
- [ ] Prints summary at the end
- [ ] Exit code 0 on success, 1 on failure

**Verify:** `cd gopro-dump && uv run pytest tests/ -v` → all tests pass

**Steps:**

- [ ] **Step 1: Write tests**

```python
# gopro-dump/tests/test_cli.py
"""Tests for the CLI entry point."""

from pathlib import Path

from click.testing import CliRunner

from vtms_gopro_dump.cli import main


def _make_gopro_card(path: Path) -> Path:
    """Create a realistic fake GoPro SD card."""
    (path / "DCIM" / "100GOPRO").mkdir(parents=True)
    (path / "MISC").mkdir()
    (path / "DCIM" / "100GOPRO" / "GX010001.MP4").write_bytes(b"x" * 1024)
    (path / "DCIM" / "100GOPRO" / "GX010001.THM").write_bytes(b"thumb")
    return path


class TestCli:
    """Test CLI end-to-end."""

    def test_full_workflow(self, tmp_path):
        card = _make_gopro_card(tmp_path / "card")
        dest = tmp_path / "footage"
        runner = CliRunner()

        result = runner.invoke(main, ["--source", str(card), "--dest", str(dest)])

        assert result.exit_code == 0
        assert "Copied: 2" in result.output
        assert "Card is ready" in result.output
        # Files should be at destination
        assert any(dest.rglob("GX010001.MP4"))
        # Source DCIM should be empty of files
        assert list((card / "DCIM").rglob("*.*")) == []

    def test_no_delete_flag(self, tmp_path):
        card = _make_gopro_card(tmp_path / "card")
        dest = tmp_path / "footage"
        runner = CliRunner()

        result = runner.invoke(main, ["--source", str(card), "--dest", str(dest), "--no-delete"])

        assert result.exit_code == 0
        assert "Copied: 2" in result.output
        # Source files should still exist
        assert (card / "DCIM" / "100GOPRO" / "GX010001.MP4").exists()

    def test_dry_run(self, tmp_path):
        card = _make_gopro_card(tmp_path / "card")
        dest = tmp_path / "footage"
        runner = CliRunner()

        result = runner.invoke(main, ["--source", str(card), "--dest", str(dest), "--dry-run"])

        assert result.exit_code == 0
        assert "would copy" in result.output
        assert not dest.exists()

    def test_no_source_no_card_found(self, tmp_path):
        runner = CliRunner()

        result = runner.invoke(main, ["--dest", str(tmp_path / "footage")])

        assert result.exit_code != 0
        assert "No GoPro SD card found" in result.output
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd gopro-dump && uv run pytest tests/test_cli.py -v`
Expected: FAIL (cli.main still raises SystemExit(1))

- [ ] **Step 3: Update cli.py**

```python
# gopro-dump/src/vtms_gopro_dump/cli.py
"""CLI entry point for vtms-gopro-dump using Click."""

from __future__ import annotations

from pathlib import Path

import click

from . import __version__
from .cleanup import cleanup_dcim
from .discover import find_gopro_mount
from .transfer import transfer_files


def _format_size(nbytes: int) -> str:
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
```

- [ ] **Step 4: Run all tests**

Run: `cd gopro-dump && uv run pytest tests/ -v`
Expected: all tests pass

- [ ] **Step 5: Run lint**

Run: `cd gopro-dump && uv run ruff check src/ tests/`
Expected: no issues

- [ ] **Step 6: Commit**

```bash
git add gopro-dump/src/vtms_gopro_dump/cli.py gopro-dump/tests/test_cli.py
git commit -m "feat(gopro-dump): wire CLI with full dump workflow"
```

---

### Task 6: Final Verification & CLAUDE.md

**Goal:** Run the full lint+test suite, update CLAUDE.md with the new component, and push.

**Files:**
- Modify: `CLAUDE.md` (add gopro-dump to tables)

**Acceptance Criteria:**
- [ ] `make gopro-dump-lint` passes
- [ ] `make gopro-dump-test` passes
- [ ] CLAUDE.md documents the new component

**Verify:** `make gopro-dump-lint && make gopro-dump-test` → both pass

**Steps:**

- [ ] **Step 1: Run full suite**

Run: `make gopro-dump-lint && make gopro-dump-test`
Expected: ruff clean, all pytest tests pass

- [ ] **Step 2: Update CLAUDE.md**

Add to the Build & Test Commands table:

```markdown
| Python gopro-dump | `make gopro-dump-lint` | `make gopro-dump-test` | `make gopro-dump-run` |
```

Add to the Toolchains table:

```markdown
| `gopro-dump/` | Python 3.10+ | uv | ruff |
```

Add to Architecture > Key components:

```markdown
- **gopro-dump/** — CLI tool to dump GoPro SD card footage to attached storage and clear the card for reuse.
```

- [ ] **Step 3: Commit and push**

```bash
git add CLAUDE.md
git commit -m "docs: add gopro-dump to CLAUDE.md"
git push origin main
```
