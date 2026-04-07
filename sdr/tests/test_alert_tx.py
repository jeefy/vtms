"""Tests for alert_tx module."""

import threading
from unittest.mock import MagicMock, patch

import numpy as np

from vtms_sdr.alert_tx import AlertTransmitter


class TestAlertTransmitterEnabled:
    def test_disabled_by_default(self):
        tx = AlertTransmitter()
        assert not tx.enabled

    def test_speak_returns_false_when_disabled(self):
        tx = AlertTransmitter()
        assert tx.speak("test") is False

    def test_enabled_property(self):
        tx = AlertTransmitter()
        tx.enabled = True
        assert tx.enabled
        tx.enabled = False
        assert not tx.enabled


class TestAlertTransmitterCooldown:
    @patch("vtms_sdr.alert_tx.sd")
    @patch("vtms_sdr.alert_tx.sf")
    @patch("vtms_sdr.alert_tx.pyttsx3")
    def test_cooldown_blocks_repeat(self, mock_tts, mock_sf, mock_sd):
        mock_engine = MagicMock()
        mock_tts.init.return_value = mock_engine
        mock_sf.read.return_value = (np.zeros(4800, dtype=np.float32), 48000)

        tx = AlertTransmitter(cooldown_s=60.0)
        tx.enabled = True

        assert tx.speak("first", "oil") is True
        assert tx.speak("second", "oil") is False  # on cooldown

    @patch("vtms_sdr.alert_tx.sd")
    @patch("vtms_sdr.alert_tx.sf")
    @patch("vtms_sdr.alert_tx.pyttsx3")
    def test_different_types_independent(self, mock_tts, mock_sf, mock_sd):
        mock_engine = MagicMock()
        mock_tts.init.return_value = mock_engine
        mock_sf.read.return_value = (np.zeros(4800, dtype=np.float32), 48000)

        tx = AlertTransmitter(cooldown_s=60.0)
        tx.enabled = True

        assert tx.speak("oil alert", "oil") is True
        assert tx.speak("temp alert", "temp") is True  # different type


class TestAlertTransmitterTxLock:
    @patch("vtms_sdr.alert_tx.sd")
    @patch("vtms_sdr.alert_tx.sf")
    @patch("vtms_sdr.alert_tx.pyttsx3")
    def test_busy_returns_false(self, mock_tts, mock_sf, mock_sd):
        play_started = threading.Event()
        play_done = threading.Event()

        def slow_play(*args, **kwargs):
            play_started.set()
            play_done.wait(timeout=5.0)

        mock_sd.play.side_effect = slow_play
        mock_engine = MagicMock()
        mock_tts.init.return_value = mock_engine
        mock_sf.read.return_value = (np.zeros(4800, dtype=np.float32), 48000)

        tx = AlertTransmitter(cooldown_s=0)
        tx.enabled = True

        t = threading.Thread(target=tx.speak, args=("first", "a"))
        t.start()
        play_started.wait(timeout=2.0)

        assert tx.speak("second", "b") is False  # busy

        play_done.set()
        t.join(timeout=2.0)


class TestAlertTransmitterMuteCallbacks:
    @patch("vtms_sdr.alert_tx.sd")
    @patch("vtms_sdr.alert_tx.sf")
    @patch("vtms_sdr.alert_tx.pyttsx3")
    def test_mute_called_around_tx(self, mock_tts, mock_sf, mock_sd):
        mock_engine = MagicMock()
        mock_tts.init.return_value = mock_engine
        mock_sf.read.return_value = (np.zeros(4800, dtype=np.float32), 48000)

        mute = MagicMock()
        unmute = MagicMock()

        tx = AlertTransmitter(cooldown_s=0)
        tx.enabled = True
        tx.set_mute_callbacks(mute, unmute)

        tx.speak("test")

        mute.assert_called_once()
        unmute.assert_called_once()

    @patch("vtms_sdr.alert_tx.sd")
    @patch("vtms_sdr.alert_tx.sf")
    @patch("vtms_sdr.alert_tx.pyttsx3")
    def test_unmute_called_on_error(self, mock_tts, mock_sf, mock_sd):
        mock_engine = MagicMock()
        mock_tts.init.return_value = mock_engine
        mock_sf.read.side_effect = RuntimeError("file error")

        mute = MagicMock()
        unmute = MagicMock()

        tx = AlertTransmitter(cooldown_s=0)
        tx.enabled = True
        tx.set_mute_callbacks(mute, unmute)

        result = tx.speak("test")
        assert result is False
        unmute.assert_called_once()


class TestAlertTransmitterTruncation:
    @patch("vtms_sdr.alert_tx.sd")
    @patch("vtms_sdr.alert_tx.sf")
    @patch("vtms_sdr.alert_tx.pyttsx3")
    def test_audio_truncated_to_max_duration(self, mock_tts, mock_sf, mock_sd):
        mock_engine = MagicMock()
        mock_tts.init.return_value = mock_engine
        long_audio = np.zeros(48000 * 30, dtype=np.float32)
        mock_sf.read.return_value = (long_audio, 48000)

        tx = AlertTransmitter(cooldown_s=0, max_duration_s=10.0)
        tx.enabled = True
        tx.speak("long message")

        play_call = mock_sd.play.call_args
        played_audio = play_call[0][0]
        expected_max = int((10.0 + 0.6) * 48000)
        assert len(played_audio) <= expected_max
