"""Tests for GoPro footage preprocessing."""

from pathlib import Path
from unittest.mock import patch

import pytest

from vtms_gopro_dump.preprocess import (
    GOPRO_CHAPTER_RE,
    group_recordings,
    preprocess_directory,
    remove_sidecars,
)


def _touch(path: Path, content: bytes = b"data") -> Path:
    """Create a file with content."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(content)
    return path


class TestGoProChapterRegex:
    """Test GoPro filename pattern matching."""

    @pytest.mark.parametrize("name,mode,chapter,rec_id", [
        ("GH010078.MP4", "GH", "01", "0078"),
        ("GX020042.MP4", "GX", "02", "0042"),
        ("GL030001.MP4", "GL", "03", "0001"),
        ("GH010078.mp4", "GH", "01", "0078"),
    ])
    def test_matches_gopro_names(self, name, mode, chapter, rec_id):
        m = GOPRO_CHAPTER_RE.match(name)
        assert m is not None
        assert m.group("mode") == mode
        assert m.group("chapter") == chapter
        assert m.group("id") == rec_id

    @pytest.mark.parametrize("name", [
        "random_video.mp4",
        "GOPR0042.MP4",
        "GH01007.MP4",
        "photo.JPG",
    ])
    def test_rejects_non_gopro(self, name):
        assert GOPRO_CHAPTER_RE.match(name) is None


class TestGroupRecordings:
    """Test chapter grouping logic."""

    def test_groups_chapters(self, tmp_path):
        _touch(tmp_path / "GX010078.MP4")
        _touch(tmp_path / "GX020078.MP4")
        _touch(tmp_path / "GX030078.MP4")
        _touch(tmp_path / "GX010079.MP4")

        groups = group_recordings(tmp_path)

        assert len(groups) == 2
        assert len(groups["GX_0078"]) == 3
        assert len(groups["GX_0079"]) == 1

    def test_ignores_sidecars(self, tmp_path):
        _touch(tmp_path / "GX010078.MP4")
        _touch(tmp_path / "GX010078.LRV")
        _touch(tmp_path / "GX010078.THM")

        groups = group_recordings(tmp_path)

        assert len(groups) == 1
        assert len(groups["GX_0078"]) == 1

    def test_empty_directory(self, tmp_path):
        groups = group_recordings(tmp_path)
        assert groups == {}

    def test_chapters_sorted(self, tmp_path):
        # Create out of order
        _touch(tmp_path / "GX030078.MP4")
        _touch(tmp_path / "GX010078.MP4")
        _touch(tmp_path / "GX020078.MP4")

        groups = group_recordings(tmp_path)
        names = [f.name for f in groups["GX_0078"]]
        assert names == ["GX010078.MP4", "GX020078.MP4", "GX030078.MP4"]


class TestRemoveSidecars:
    """Test sidecar file removal."""

    def test_removes_lrv_and_thm(self, tmp_path):
        _touch(tmp_path / "GX010078.MP4")
        _touch(tmp_path / "GX010078.LRV")
        _touch(tmp_path / "GX010078.THM")
        _touch(tmp_path / "GX010078.lrv")

        count = remove_sidecars(tmp_path)

        assert count == 3
        assert (tmp_path / "GX010078.MP4").exists()
        assert not (tmp_path / "GX010078.LRV").exists()
        assert not (tmp_path / "GX010078.THM").exists()

    def test_dry_run(self, tmp_path):
        _touch(tmp_path / "GX010078.LRV")

        count = remove_sidecars(tmp_path, dry_run=True)

        assert count == 1
        assert (tmp_path / "GX010078.LRV").exists()


class TestPreprocessDirectory:
    """Test full preprocessing pipeline."""

    @patch("vtms_gopro_dump.preprocess.merge_chapters")
    @patch("vtms_gopro_dump.preprocess.extract_gps", return_value=42)
    def test_single_chapter_recording(self, mock_gps, mock_merge, tmp_path):
        _touch(tmp_path / "GX010078.MP4")

        result = preprocess_directory(tmp_path)

        assert result.recordings_merged == 1
        mock_merge.assert_called_once()
        mock_gps.assert_called_once()

    @patch("vtms_gopro_dump.preprocess.merge_chapters")
    @patch("vtms_gopro_dump.preprocess.extract_gps", return_value=100)
    def test_multi_chapter_recording(self, mock_gps, mock_merge, tmp_path):
        _touch(tmp_path / "GX010078.MP4")
        _touch(tmp_path / "GX020078.MP4")
        _touch(tmp_path / "GX030078.MP4")

        result = preprocess_directory(tmp_path)

        assert result.recordings_merged == 1
        # merge_chapters called with 3 chapters
        chapters = mock_merge.call_args[0][0]
        assert len(chapters) == 3

    @patch("vtms_gopro_dump.preprocess.merge_chapters")
    @patch("vtms_gopro_dump.preprocess.extract_gps", return_value=0)
    def test_removes_sidecars(self, mock_gps, mock_merge, tmp_path):
        _touch(tmp_path / "GX010078.MP4")
        _touch(tmp_path / "GX010078.LRV")
        _touch(tmp_path / "GX010078.THM")

        result = preprocess_directory(tmp_path)

        assert result.sidecars_removed == 2
        assert not (tmp_path / "GX010078.LRV").exists()
        assert not (tmp_path / "GX010078.THM").exists()

    def test_dry_run(self, tmp_path):
        _touch(tmp_path / "GX010078.MP4")
        _touch(tmp_path / "GX010078.LRV")

        result = preprocess_directory(tmp_path, dry_run=True)

        assert result.recordings_merged == 1
        assert result.sidecars_removed == 1
        # Original files should still exist
        assert (tmp_path / "GX010078.MP4").exists()
        assert (tmp_path / "GX010078.LRV").exists()
