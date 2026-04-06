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
        file_map = {f: tmp_path / "dest" / f.name for f in files}

        count = cleanup_dcim(source, file_map)

        assert count == 3
        assert not any(f.exists() for f in files)
        assert (source / "DCIM" / "100GOPRO").is_dir()

    def test_aborts_if_untransferred_file(self, tmp_path):
        source = tmp_path / "sdcard"
        files = _populate_dcim(source)
        file_map = {f: tmp_path / "dest" / f.name for f in files[:2]}

        with pytest.raises(RuntimeError, match="1 file.*not transferred"):
            cleanup_dcim(source, file_map)

        assert all(f.exists() for f in files)

    def test_preserves_directory_structure(self, tmp_path):
        source = tmp_path / "sdcard"
        files = _populate_dcim(source)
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
