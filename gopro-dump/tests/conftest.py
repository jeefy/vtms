"""Shared test fixtures for vtms-gopro-dump tests."""

import pytest


@pytest.fixture(autouse=True)
def _no_stray_files(tmp_path, monkeypatch):
    """Prevent tests from creating files in the project directory."""
    monkeypatch.chdir(tmp_path)
