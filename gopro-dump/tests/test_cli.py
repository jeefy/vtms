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
