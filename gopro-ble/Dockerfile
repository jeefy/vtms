FROM python:3.13-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    bluez bluetooth libbluetooth-dev libdbus-1-dev \
    && rm -rf /var/lib/apt/lists/*

COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv

WORKDIR /app

COPY pyproject.toml ./
RUN uv sync --no-dev --no-install-project

COPY src/ src/
RUN uv sync --no-dev

ENTRYPOINT ["uv", "run", "gopro-ble"]
