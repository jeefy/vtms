"""Tests for GoPro SD card auto-detection."""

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
