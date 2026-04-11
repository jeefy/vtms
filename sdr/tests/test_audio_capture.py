"""Tests for audio_capture module."""

from unittest.mock import MagicMock, patch

import numpy as np
import pytest

from vtms_sdr.audio_capture import (
    CAPTURE_BLOCK_SIZE,
    CAPTURE_SAMPLE_RATE,
    audio_rms_db,
    capture_stream,
    detect_k1pro,
)


class TestAudioRmsDb:
    def test_silence_returns_negative_100(self):
        audio = np.zeros(2400, dtype=np.float32)
        assert audio_rms_db(audio) == -100.0

    def test_full_scale_sine(self):
        t = np.arange(2400) / 48000
        audio = np.sin(2 * np.pi * 1000 * t).astype(np.float32)
        db = audio_rms_db(audio)
        assert -3.5 < db < -2.5

    def test_half_amplitude_sine(self):
        t = np.arange(2400) / 48000
        audio = (0.5 * np.sin(2 * np.pi * 1000 * t)).astype(np.float32)
        db = audio_rms_db(audio)
        assert -9.5 < db < -8.5

    def test_constants(self):
        assert CAPTURE_SAMPLE_RATE == 48000
        assert CAPTURE_BLOCK_SIZE == 2400


class TestDetectK1Pro:
    @patch("vtms_sdr.audio_capture.sd")
    def test_detects_cmedia_device(self, mock_sd):
        mock_sd.query_devices.return_value = [
            {"name": "Built-in Audio", "max_input_channels": 2},
            {"name": "C-Media USB Audio Device", "max_input_channels": 1},
        ]
        assert detect_k1pro() == "C-Media USB Audio Device"

    @patch("vtms_sdr.audio_capture.sd")
    def test_returns_none_when_not_found(self, mock_sd):
        mock_sd.query_devices.return_value = [
            {"name": "Built-in Audio", "max_input_channels": 2},
        ]
        assert detect_k1pro() is None

    @patch("vtms_sdr.audio_capture.sd")
    def test_skips_output_only_devices(self, mock_sd):
        mock_sd.query_devices.return_value = [
            {"name": "C-Media USB Audio Device", "max_input_channels": 0},
        ]
        assert detect_k1pro() is None

    @patch("vtms_sdr.audio_capture.sd")
    def test_detects_k1pro_name(self, mock_sd):
        mock_sd.query_devices.return_value = [
            {"name": "APRS-K1 PRO Audio", "max_input_channels": 1},
        ]
        assert detect_k1pro() == "APRS-K1 PRO Audio"


class TestCaptureStream:
    @patch("vtms_sdr.audio_capture.detect_k1pro", return_value=None)
    @patch("vtms_sdr.audio_capture.sd")
    def test_raises_when_no_device(self, mock_sd, mock_detect):
        with pytest.raises(RuntimeError, match="No K1 PRO"):
            gen = capture_stream(device=None)
            next(gen)

    @patch("vtms_sdr.audio_capture.sd")
    def test_yields_audio_blocks(self, mock_sd):
        test_blocks = [
            np.random.randn(2400, 1).astype(np.float32) for _ in range(3)
        ]
        mock_stream = MagicMock()
        mock_stream.read.side_effect = [(b, False) for b in test_blocks]
        mock_stream.__enter__ = MagicMock(return_value=mock_stream)
        mock_stream.__exit__ = MagicMock(return_value=False)
        mock_sd.InputStream.return_value = mock_stream

        gen = capture_stream(device="test")
        received = [next(gen) for _ in range(3)]

        assert len(received) == 3
        for i in range(3):
            np.testing.assert_array_equal(received[i], test_blocks[i][:, 0])

    @patch("vtms_sdr.audio_capture.sd")
    def test_opens_stream_with_correct_params(self, mock_sd):
        mock_stream = MagicMock()
        mock_stream.read.side_effect = KeyboardInterrupt
        mock_stream.__enter__ = MagicMock(return_value=mock_stream)
        mock_stream.__exit__ = MagicMock(return_value=False)
        mock_sd.InputStream.return_value = mock_stream

        gen = capture_stream(device="hw:1,0", block_size=4800, sample_rate=44100)
        try:
            next(gen)
        except (StopIteration, KeyboardInterrupt):
            pass

        mock_sd.InputStream.assert_called_once_with(
            device="hw:1,0",
            samplerate=44100,
            blocksize=4800,
            channels=1,
            dtype="float32",
        )

    @patch("vtms_sdr.audio_capture.sd")
    def test_raises_on_device_open_failure(self, mock_sd):
        mock_sd.InputStream.side_effect = Exception("Device not found")
        with pytest.raises(RuntimeError, match="Failed to open"):
            gen = capture_stream(device="nonexistent")
            next(gen)
