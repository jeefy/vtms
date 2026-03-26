"""Tests for vtms_ingest.config."""

import os

import pytest

from vtms_ingest.config import Config


class TestConfigDefaults:
    """Defaults are applied when env vars are absent."""

    def test_mqtt_defaults(self, monkeypatch):
        monkeypatch.delenv("MQTT_SERVER", raising=False)
        monkeypatch.delenv("MQTT_PORT", raising=False)
        monkeypatch.delenv("MQTT_KEEPALIVE", raising=False)
        cfg = Config()
        assert cfg.mqtt_server == "192.168.50.24"
        assert cfg.mqtt_port == 1883
        assert cfg.mqtt_keepalive == 60

    def test_postgres_defaults(self, monkeypatch):
        monkeypatch.delenv("POSTGRES_HOST", raising=False)
        monkeypatch.delenv("POSTGRES_PORT", raising=False)
        monkeypatch.delenv("POSTGRES_DATABASE", raising=False)
        cfg = Config()
        assert cfg.postgres_host == "localhost"
        assert cfg.postgres_port == 5432
        assert cfg.postgres_database == "vtms"

    def test_batch_defaults(self, monkeypatch):
        monkeypatch.delenv("BATCH_SIZE", raising=False)
        monkeypatch.delenv("FLUSH_INTERVAL", raising=False)
        cfg = Config()
        assert cfg.batch_size == 50
        assert cfg.flush_interval == 2.0

    def test_log_level_default(self, monkeypatch):
        monkeypatch.delenv("LOG_LEVEL", raising=False)
        cfg = Config()
        assert cfg.log_level == "INFO"


class TestConfigFromEnv:
    """Values are loaded from environment variables."""

    def test_postgres_host_from_env(self, monkeypatch):
        monkeypatch.setenv("POSTGRES_HOST", "db.example.com")
        cfg = Config()
        assert cfg.postgres_host == "db.example.com"

    def test_postgres_port_from_env(self, monkeypatch):
        monkeypatch.setenv("POSTGRES_PORT", "15432")
        cfg = Config()
        assert cfg.postgres_port == 15432

    def test_postgres_database_from_env(self, monkeypatch):
        monkeypatch.setenv("POSTGRES_DATABASE", "mydb")
        cfg = Config()
        assert cfg.postgres_database == "mydb"

    def test_batch_size_from_env(self, monkeypatch):
        monkeypatch.setenv("BATCH_SIZE", "100")
        cfg = Config()
        assert cfg.batch_size == 100

    def test_flush_interval_from_env(self, monkeypatch):
        monkeypatch.setenv("FLUSH_INTERVAL", "5.5")
        cfg = Config()
        assert cfg.flush_interval == 5.5

    def test_log_level_from_env(self, monkeypatch):
        monkeypatch.setenv("LOG_LEVEL", "DEBUG")
        cfg = Config()
        assert cfg.log_level == "DEBUG"


class TestConfigValidation:
    """Validation rejects bad configurations."""

    def test_missing_postgres_user(self, monkeypatch):
        monkeypatch.setenv("POSTGRES_PASSWORD", "secret")
        monkeypatch.delenv("POSTGRES_USER", raising=False)
        cfg = Config()
        with pytest.raises(EnvironmentError, match="POSTGRES_USER"):
            cfg.validate_postgres()

    def test_missing_postgres_password(self, monkeypatch):
        monkeypatch.setenv("POSTGRES_USER", "admin")
        monkeypatch.delenv("POSTGRES_PASSWORD", raising=False)
        cfg = Config()
        with pytest.raises(EnvironmentError, match="POSTGRES_PASSWORD"):
            cfg.validate_postgres()

    def test_valid_postgres(self, monkeypatch):
        monkeypatch.setenv("POSTGRES_USER", "admin")
        monkeypatch.setenv("POSTGRES_PASSWORD", "secret")
        cfg = Config()
        cfg.validate_postgres()  # should not raise

    def test_batch_size_zero(self):
        cfg = Config()
        cfg.batch_size = 0
        with pytest.raises(ValueError, match="BATCH_SIZE"):
            cfg.validate_batching()

    def test_flush_interval_negative(self):
        cfg = Config()
        cfg.flush_interval = -1.0
        with pytest.raises(ValueError, match="FLUSH_INTERVAL"):
            cfg.validate_batching()

    def test_valid_batching(self):
        cfg = Config()
        cfg.batch_size = 10
        cfg.flush_interval = 1.0
        cfg.validate_batching()  # should not raise
