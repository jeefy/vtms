"""
Configuration for VTMS Ingest server.

All settings are driven by environment variables with sensible defaults.
Calibration entries are loaded from the shared server config file.
"""

import json
import logging
import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Optional

logger = logging.getLogger("vtms_ingest")

# Default path to the shared config.json (server/data/config.json relative to repo root)
_DEFAULT_CONFIG_PATH = str(
    Path(__file__).resolve().parents[3] / "server" / "data" / "config.json"
)


@dataclass
class CalibrationEntry:
    """A single sensor calibration rule: calibrated = clamp((raw * scale) + offset)."""

    topic: str
    scale: float = 1.0
    offset: float = 0.0
    clamp_min: Optional[float] = None
    clamp_max: Optional[float] = None

    def apply(self, raw: float) -> float:
        """Apply calibration transform to a raw value."""
        result = (raw * self.scale) + self.offset
        if self.clamp_min is not None:
            result = max(result, self.clamp_min)
        if self.clamp_max is not None:
            result = min(result, self.clamp_max)
        return result


def load_calibration(config_path: str) -> dict[str, CalibrationEntry]:
    """Load calibration entries from the shared config.json.

    Returns a dict mapping topic → CalibrationEntry.  Returns empty dict
    if the file doesn't exist or has no calibration section.
    """
    try:
        with open(config_path, "r") as f:
            data = json.load(f)
    except (FileNotFoundError, json.JSONDecodeError) as e:
        logger.warning("Could not load calibration config from %s: %s", config_path, e)
        return {}

    entries: dict[str, CalibrationEntry] = {}
    for item in data.get("calibration", []):
        topic = item.get("topic")
        if not topic:
            continue
        entries[topic] = CalibrationEntry(
            topic=topic,
            scale=float(item.get("scale", 1.0)),
            offset=float(item.get("offset", 0.0)),
            clamp_min=item.get("clampMin"),
            clamp_max=item.get("clampMax"),
        )
    return entries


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

    # Calibration config path
    calibration_config_path: str = field(
        default_factory=lambda: os.environ.get(
            "CALIBRATION_CONFIG_PATH", _DEFAULT_CONFIG_PATH
        )
    )

    # Logging
    log_level: str = field(default_factory=lambda: os.environ.get("LOG_LEVEL", "INFO"))

    # Fuel watcher settings
    fuel_topic: str = field(
        default_factory=lambda: os.environ.get("FUEL_MQTT_TOPIC", "lemons/fuel/fuel_level")
    )
    refuel_threshold_pct: float = field(
        default_factory=lambda: float(os.environ.get("REFUEL_THRESHOLD_PCT", "30"))
    )
    refuel_window_secs: int = field(
        default_factory=lambda: int(os.environ.get("REFUEL_WINDOW_SECS", "300"))
    )
    refuel_cooldown_secs: int = field(
        default_factory=lambda: int(os.environ.get("REFUEL_COOLDOWN_SECS", "300"))
    )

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
