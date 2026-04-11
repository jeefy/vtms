# GoPro SD Card Dump Tool

**Date:** 2026-04-06
**Component:** `gopro-dump/`
**Purpose:** CLI tool to dump GoPro footage off an SD card to attached storage on base-pi, then clear the card for reuse.

## Context

The team runs a GoPro on the race car during 24 Hours of Lemons events. Between stints, the SD card needs to be pulled, footage archived, and the card cleared for the next stint. This tool automates that workflow.

The existing `gopro-ble/` subproject (BLE control + livestream) was abandoned. This tool is independent — it works with the physical SD card, not the camera itself.

## Workflow

1. Pull SD card from GoPro, insert into card reader on base-pi
2. Mount the card (standard Linux automount or manual `mount`)
3. Run `vtms-gopro-dump`
4. Tool copies all media to attached storage, then clears the card
5. Unmount, reinsert into GoPro

## Project Structure

Follows existing Python subproject patterns (uv, Click, ruff, pytest):

```
gopro-dump/
├── pyproject.toml
├── src/
│   └── vtms_gopro_dump/
│       ├── __init__.py
│       ├── __main__.py      # Click CLI entry point
│       ├── discover.py      # Find mounted GoPro SD card
│       ├── transfer.py      # Copy files with duplicate detection
│       └── cleanup.py       # Delete DCIM contents
├── tests/
│   ├── __init__.py
│   ├── conftest.py
│   └── test_discover.py
│   └── test_transfer.py
│   └── test_cleanup.py
└── uv.lock
```

## CLI Interface

```
vtms-gopro-dump [OPTIONS]

Options:
  --source PATH        Mount point of GoPro SD card (default: auto-detect)
  --dest PATH          Destination directory (default: /mnt/footage)
  --no-delete          Copy files but don't clear the card afterward
  --dry-run            Show what would be copied/deleted without doing it
  -v, --verbose        Verbose output
```

## Auto-Detection

When `--source` is not provided, the tool scans mounted volumes for a GoPro SD card by looking for:
- A `DCIM/` directory at the mount root
- Presence of `MISC/` directory or `Get_started_with_GoPro.url` — telltale GoPro markers

Scans `/media/`, `/mnt/`, and `/run/media/` for mounted volumes. If exactly one match is found, it's used automatically. If multiple or zero matches, the tool errors with a message asking the user to specify `--source`.

## Transfer Logic

### File Discovery
- Recursively walk `<source>/DCIM/` to find all files
- GoPro organizes media as `DCIM/100GOPRO/`, `DCIM/101GOPRO/`, etc.
- Collects all file types: `.MP4`, `.LRV`, `.THM`, `.JPG`, `.GPR`

### Destination Layout
- Files are written to `<dest>/<date>/<filename>` where `<date>` is the file's modification date formatted as `YYYY-MM-DD`
- This naturally separates footage from different race days

### Duplicate Detection
- Before copying, check if the destination file exists with the same file size
- Same name + same size → skip (already transferred)
- Same name + different size → copy with numeric suffix (e.g., `GX010042_1.MP4`)

### Copy Mechanics
- `shutil.copy2` to preserve file metadata (timestamps)
- Progress output per file: filename, size
- Summary at completion: files copied, files skipped, total size, elapsed time

## Cleanup Logic

### Preconditions
- Only runs after transfer completes (skipped with `--no-delete`)
- **Safety check:** every file in `DCIM/` must either have been successfully copied in this run OR already exist at the destination (matched by filename + size)
- If any file failed to transfer, cleanup is aborted entirely with a report of which files failed

### Behavior
- Delete all media files within `DCIM/1xxGOPRO/` subdirectories
- Preserve the directory structure (`DCIM/100GOPRO/` etc. remain as empty dirs)
- Leave everything outside `DCIM/` untouched (firmware, settings, `MISC/`)

### Output
```
Cleared 47 files from DCIM/
Card is ready for use.
```

## Dependencies

- `click` — CLI framework (matches sdr/ pattern)
- `ruff` — linting (dev)
- `pytest` — testing (dev)

No external libraries needed beyond stdlib for the actual file operations.

## Makefile Targets

```makefile
gopro-dump-install:
gopro-dump-test:
gopro-dump-lint:
gopro-dump-format:
gopro-dump-run:
```

Added to aggregate `test`, `lint`, and `ci` targets.

## What This Tool Does NOT Do

- No MQTT integration or dashboard visibility (can be added later)
- No GoPro WiFi/BLE communication — works with the physical SD card only
- No transcoding or video processing
- No scheduled/automatic runs — manual CLI invocation only
