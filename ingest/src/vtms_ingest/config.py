"""
Configuration for VTMS Ingest server.

All settings are driven by environment variables with sensible defaults.
"""

import os
from dataclasses import dataclass, field


@dataclass
class Config:
    """Configuration for the MQTT → PostgreSQL ingest pipeline."""

    # MQTT settings
    mqtt_server: str = field(
        default_factory=lambda: os.environ.get("MQTT_SERVER", "192.168.50.24")
    )
    mqtt_port: int = field(
        default_factory=lambda: int(os.environ.get("MQTT_PORT", "1883"))
    )
    mqtt_keepalive: int = field(
        default_factory=lambda: int(os.environ.get("MQTT_KEEPALIVE", "60"))
    )

    # PostgreSQL settings — all env-driven
    postgres_host: str = field(
        default_factory=lambda: os.environ.get("POSTGRES_HOST", "localhost")
    )
    postgres_port: int = field(
        default_factory=lambda: int(os.environ.get("POSTGRES_PORT", "5432"))
    )
    postgres_database: str = field(
        default_factory=lambda: os.environ.get("POSTGRES_DATABASE", "vtms")
    )
    postgres_user: str = field(
        default_factory=lambda: os.environ.get("POSTGRES_USER", "")
    )
    postgres_password: str = field(
        default_factory=lambda: os.environ.get("POSTGRES_PASSWORD", "")
    )

    # Batching settings
    batch_size: int = field(
        default_factory=lambda: int(os.environ.get("BATCH_SIZE", "50"))
    )
    flush_interval: float = field(
        default_factory=lambda: float(os.environ.get("FLUSH_INTERVAL", "2.0"))
    )

    # Logging
    log_level: str = field(default_factory=lambda: os.environ.get("LOG_LEVEL", "INFO"))

    def validate_postgres(self):
        """Validate that Postgres credentials are set via env vars."""
        if not self.postgres_user:
            raise EnvironmentError("POSTGRES_USER environment variable is required")
        if not self.postgres_password:
            raise EnvironmentError("POSTGRES_PASSWORD environment variable is required")

    def validate_batching(self):
        """Validate batching parameters are sensible."""
        if self.batch_size < 1:
            raise ValueError("BATCH_SIZE must be >= 1")
        if self.flush_interval <= 0:
            raise ValueError("FLUSH_INTERVAL must be > 0")


config = Config()
