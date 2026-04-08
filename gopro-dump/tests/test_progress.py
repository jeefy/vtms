"""Tests for ProgressReporter JSON output."""

import json
import io

from vtms_gopro_dump.progress import ProgressReporter


class TestProgressReporter:
    def test_stage_event(self):
        buf = io.StringIO()
        pr = ProgressReporter(buf)
        pr.stage("transfer", "Starting transfer")
        event = json.loads(buf.getvalue().strip())
        assert event["event"] == "stage"
        assert event["stage"] == "transfer"
        assert event["message"] == "Starting transfer"

    def test_file_event(self):
        buf = io.StringIO()
        pr = ProgressReporter(buf)
        pr.file("copy", "GX010078.MP4", 4294967296, done=3, total=47)
        event = json.loads(buf.getvalue().strip())
        assert event["event"] == "file"
        assert event["action"] == "copy"
        assert event["file"] == "GX010078.MP4"
        assert event["bytes"] == 4294967296
        assert event["done"] == 3
        assert event["total"] == 47

    def test_stage_done_event(self):
        buf = io.StringIO()
        pr = ProgressReporter(buf)
        pr.stage_done("transfer", copied=45, skipped=2, failed=0, bytes=98765432100, elapsed=142.3)
        event = json.loads(buf.getvalue().strip())
        assert event["event"] == "stage_done"
        assert event["stage"] == "transfer"
        assert event["copied"] == 45

    def test_merge_event(self):
        buf = io.StringIO()
        pr = ProgressReporter(buf)
        pr.merge(["GX010078.MP4", "GX020078.MP4"], "2026-04-07_14-23-15.mp4")
        event = json.loads(buf.getvalue().strip())
        assert event["event"] == "merge"
        assert event["files"] == ["GX010078.MP4", "GX020078.MP4"]

    def test_gps_event(self):
        buf = io.StringIO()
        pr = ProgressReporter(buf)
        pr.gps("video.mp4", 342, "video.gpx")
        event = json.loads(buf.getvalue().strip())
        assert event["event"] == "gps"
        assert event["points"] == 342

    def test_done_event(self):
        buf = io.StringIO()
        pr = ProgressReporter(buf)
        pr.done("GoPro dump complete")
        event = json.loads(buf.getvalue().strip())
        assert event["event"] == "done"

    def test_error_event(self):
        buf = io.StringIO()
        pr = ProgressReporter(buf)
        pr.error("transfer", "No space left on device")
        event = json.loads(buf.getvalue().strip())
        assert event["event"] == "error"
        assert event["stage"] == "transfer"

    def test_multiple_events_are_newline_separated(self):
        buf = io.StringIO()
        pr = ProgressReporter(buf)
        pr.stage("transfer", "Starting")
        pr.done("Complete")
        lines = buf.getvalue().strip().split("\n")
        assert len(lines) == 2
