"""Tests for file transfer logic."""

import os
from datetime import datetime
from pathlib import Path

from vtms_gopro_dump.transfer import transfer_files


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
