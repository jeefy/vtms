"""Tests for K1 PRO CLI options."""

from unittest.mock import patch
from click.testing import CliRunner

from vtms_sdr.cli import main


class TestRecordAudioSourceOption:
    def test_audio_source_option_accepted(self):
        """--audio-source should be a valid option."""
        runner = CliRunner()
        result = runner.invoke(main, ["record", "--help"])
        assert "--audio-source" in result.output

    def test_alsa_device_option_accepted(self):
        runner = CliRunner()
        result = runner.invoke(main, ["record", "--help"])
        assert "--alsa-device" in result.output

    def test_tx_enabled_option_accepted(self):
        runner = CliRunner()
        result = runner.invoke(main, ["record", "--help"])
        assert "--tx-enabled" in result.output

    def test_tx_cooldown_option_accepted(self):
        runner = CliRunner()
        result = runner.invoke(main, ["record", "--help"])
        assert "--tx-cooldown" in result.output

    @patch("vtms_sdr.audio_capture.detect_k1pro", return_value=None)
    @patch("vtms_sdr.session.RecordingSession.run", return_value={
        "file": "test.wav", "audio_duration_sec": 0.0, "file_size_bytes": 0,
    })
    def test_auto_source_falls_back_to_sdr(self, mock_run, mock_detect):
        """--audio-source auto without K1 PRO should fall back to SDR."""
        runner = CliRunner()
        runner.invoke(main, [
            "record", "-f", "146.52M", "--audio-source", "auto",
        ])
        mock_detect.assert_called_once()
