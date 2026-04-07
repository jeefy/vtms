"""Tests for K1 PRO mode in session.py."""

from pathlib import Path
from unittest.mock import MagicMock, patch

import numpy as np

from vtms_sdr.session import RecordConfig, RecordingSession


class TestRecordConfigK1Pro:
    def test_audio_source_default(self):
        cfg = RecordConfig(
            freq=435_625_000, mod="fm",
            output_path=Path("test.wav"), audio_format="wav",
        )
        assert cfg.audio_source == "sdr"
        assert cfg.alsa_device is None
        assert cfg.alert_tx is None

    def test_k1pro_fields(self):
        mock_tx = MagicMock()
        cfg = RecordConfig(
            freq=435_625_000, mod="fm",
            output_path=Path("test.wav"), audio_format="wav",
            audio_source="k1pro", alsa_device="hw:1,0",
            alert_tx=mock_tx,
        )
        assert cfg.audio_source == "k1pro"
        assert cfg.alsa_device == "hw:1,0"
        assert cfg.alert_tx is mock_tx


class TestRecordingSessionK1Pro:
    def _make_config(self, tmp_path, **overrides):
        defaults = dict(
            freq=435_625_000, mod="fm",
            output_path=tmp_path / "test.wav", audio_format="wav",
            audio_source="k1pro", squelch_db=-100.0,
        )
        defaults.update(overrides)
        return RecordConfig(**defaults)

    @patch("vtms_sdr.session.RecordingSession._run_headless")
    @patch("vtms_sdr.audio_capture.capture_stream")
    def test_k1pro_delegates_to_run_k1pro(self, mock_capture, mock_headless, tmp_path):
        """audio_source='k1pro' should NOT open SDR device."""
        mock_headless.return_value = {"file": "test.wav", "audio_duration_sec": 1.0, "file_size_bytes": 100}
        cfg = self._make_config(tmp_path)
        session = RecordingSession(cfg)
        stats = session.run()
        assert stats.get("file") == "test.wav"
        mock_headless.assert_called_once()

    @patch("vtms_sdr.audio_capture.capture_stream")
    def test_k1pro_audio_stream_yields_tuples(self, mock_capture, tmp_path):
        """K1 PRO audio_stream should yield (power_db, audio) tuples."""
        test_blocks = [
            np.sin(np.arange(2400) / 48000 * 2 * np.pi * 1000).astype(np.float32)
            for _ in range(3)
        ]
        mock_capture.return_value = iter(test_blocks)

        cfg = self._make_config(tmp_path, squelch_db=-100.0)
        session = RecordingSession(cfg)

        captured_items = []

        def fake_headless(cfg, audio_stream_fn, recorder_holder=None):
            for item in audio_stream_fn():
                captured_items.append(item)
                if len(captured_items) >= 3:
                    break
            return {"file": "t.wav", "audio_duration_sec": 0, "file_size_bytes": 0}

        with patch.object(session, "_run_headless", side_effect=fake_headless):
            session.run()

        assert len(captured_items) == 3
        for power_db, audio in captured_items:
            assert isinstance(power_db, float)
            assert isinstance(audio, np.ndarray)
            assert audio.dtype == np.float32

    @patch("vtms_sdr.audio_capture.capture_stream")
    def test_k1pro_squelch_silences_quiet_blocks(self, mock_capture, tmp_path):
        """Blocks below squelch should be silence-filled."""
        quiet = np.full(2400, 1e-6, dtype=np.float32)
        mock_capture.return_value = iter([quiet])

        cfg = self._make_config(tmp_path, squelch_db=-20.0, squelch_hold_s=0)
        session = RecordingSession(cfg)

        captured = []

        def fake_headless(cfg, audio_stream_fn, recorder_holder=None):
            for item in audio_stream_fn():
                captured.append(item)
                break
            return {"file": "t.wav", "audio_duration_sec": 0, "file_size_bytes": 0}

        with patch.object(session, "_run_headless", side_effect=fake_headless):
            session.run()

        _, audio = captured[0]
        assert float(np.max(np.abs(audio))) < 1e-5  # silence


class TestApplyK1ProControl:
    def test_set_squelch(self):
        from vtms_sdr.session import _apply_k1pro_control

        recorder = MagicMock()
        sm = MagicMock()
        cfg = MagicMock()

        _apply_k1pro_control("set_squelch", "-25.0", recorder, sm, cfg)

        assert cfg.squelch_db == -25.0
        assert recorder.squelch_db == -25.0
        sm.update.assert_called_with("squelch_db", -25.0)

    def test_set_tx_enabled(self):
        from vtms_sdr.session import _apply_k1pro_control

        alert_tx = MagicMock()
        cfg = MagicMock()
        cfg.alert_tx = alert_tx

        _apply_k1pro_control("set_tx_enabled", "true", None, None, cfg)

        assert alert_tx.enabled is True

    def test_set_recording_pause(self):
        from vtms_sdr.session import _apply_k1pro_control

        recorder = MagicMock()
        sm = MagicMock()
        cfg = MagicMock()

        _apply_k1pro_control("set_recording", "false", recorder, sm, cfg)
        recorder.pause.assert_called_once()


class TestAlertTxMuteWiring:
    @patch("vtms_sdr.audio_capture.capture_stream")
    def test_alert_tx_mute_wired(self, mock_capture, tmp_path):
        """alert_tx.set_mute_callbacks should be called with recorder pause/unpause."""
        mock_capture.return_value = iter([])
        alert_tx = MagicMock()

        cfg = RecordConfig(
            freq=435_625_000, mod="fm",
            output_path=tmp_path / "test.wav", audio_format="wav",
            audio_source="k1pro", squelch_db=-100.0,
            alert_tx=alert_tx,
        )
        session = RecordingSession(cfg)
        session.run()

        alert_tx.set_mute_callbacks.assert_called_once()
        args = alert_tx.set_mute_callbacks.call_args[0]
        assert callable(args[0])  # mute_fn
        assert callable(args[1])  # unmute_fn
