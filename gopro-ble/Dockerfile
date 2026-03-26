FROM python:3.13-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    bluez bluetooth libbluetooth-dev libdbus-1-dev locales \
    network-manager wpasupplicant \
    && sed -i 's/^# *en_US.UTF-8/en_US.UTF-8/' /etc/locale.gen \
    && locale-gen \
    && rm -rf /var/lib/apt/lists/*

ENV LANG=en_US.UTF-8
ENV LC_ALL=en_US.UTF-8

COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv

WORKDIR /app

COPY pyproject.toml ./
RUN uv sync --no-dev --no-install-project

COPY src/ src/
RUN uv sync --no-dev

ENTRYPOINT ["uv", "run", "gopro-ble"]
