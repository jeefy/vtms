# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

VTMS (Vehicle Telemetry Monitoring System) is a monorepo for 24 Hours of Lemons race car telemetry. It captures real-time vehicle data (OBD-II, GPS, analog sensors, temperatures) and displays it on a live dashboard. The system runs across two Raspberry Pis: **car-pi** (in-vehicle data collection) and **base-pi** (dashboard, SDR monitoring).

## Build & Test Commands

All commands go through `make`. Never use raw `pip`, `npm`, or `yarn`.

| Scope | Lint | Test | Build/Run |
|-------|------|------|-----------|
| Python client | `make client-lint` | `make client-test` | `make client-run` |
| Python ingest | `make ingest-lint` | `make ingest-test` | `make ingest-run` |
| Python SDR | `make sdr-lint` | `make sdr-test` | `make sdr-run` |
| Python lemons | `make lemons-lint` | `make lemons-test` | — |
| Python gopro-dump | `make gopro-dump-lint` | `make gopro-dump-test` | `make gopro-dump-run` |
| Node server | — | `make server-test` | `make server-build` / `make server-dev` |
| React web | — | `make web-test` | `make web-build` / `make web-dev` |
| ESP32 firmware | — | `make esp32-test` | `make flash-<device>` |
| OTA server | — | `make ota-test` | — |
| **All tests** | `make lint` | `make test` | — |
| **CI suite** | | `make ci` | (lint + build + type-check) |

Single test: `cd <component> && uv run pytest tests/test_foo.py -v` (Python) or `pnpm --filter <pkg> test -- test_file` (Node).

## Toolchains

| Directory | Language | Package Manager | Linter |
|-----------|----------|-----------------|--------|
| `client/` | Python 3.11+ | uv | ruff |
| `ingest/` | Python | uv | ruff |
| `sdr/` | Python 3.10+ | uv | ruff |
| `lemons/` | Python 3.10+ | uv | ruff |
| `gopro-dump/` | Python 3.10+ | uv | ruff |
| `server/` | TypeScript | pnpm | tsc strict |
| `web/` | TypeScript/React | pnpm | tsc strict |
| `arduino/` | MicroPython/C++ | mpremote/esptool | — |
| `ota/` | Python | pip | — |
| `deploy/` | Ansible/YAML | — | — |

## Architecture

**Data flow:** ESP32 sensors + OBD-II client → MQTT broker → Express server + PostgreSQL (via ingest) → React dashboard (WebSocket/MQTT).

Key components:
- **client/** — Runs on car-pi. Reads OBD-II and GPS, publishes to MQTT topics (`lemons/RPM`, `lemons/SPEED`, `lemons/gps/*`).
- **server/** — Express 5 API (port 3001) + WebSocket (port 9002). Proxies GoPro API, relays video via FFmpeg→JSMpeg, manages sessions/sectors/strategy.
- **web/** — React 18 + Vite dashboard. MQTT over WebSocket, Leaflet GPS map, SVG radial gauges, GoPro live preview.
- **sdr/** — RTL-SDR radio recorder/scanner with Click CLI. FM/AM demodulation, Whisper transcription, curses monitor UI.
- **ingest/** — MQTT→PostgreSQL bridge.
- **arduino/** — ESP32 MicroPython devices (analog_sensors, thermoprobe, temp_sensor, led_controller, fuel_gauge) with shared `common/` modules (boot, MQTT, OTA).
- **ota/** — HTTP firmware distribution server for ESP32 OTA updates. Scans `arduino/` dirs, serves manifests and files.
- **gopro-dump/** — CLI tool to dump GoPro SD card footage to attached storage on base-pi and clear the card for reuse.
- **deploy/** — Ansible playbooks targeting car-pi and base-pi. Docker Compose orchestration.

## Git Workflow

- Push to `origin` (Gitea) only. The `github` remote is a manual mirror.
- Conventional commits with scope: `feat(web):`, `fix(server):`, `refactor(client):`, `harden(deploy):`, `docs:`.
- Feature branches (`feat/`, `fix/`, `refactor/`) for non-trivial work; small fixes directly on `main`.
- Run relevant `make` test targets before committing.
- After finishing work: commit and push to Gitea. Do NOT wait for explicit permission.
- Monitor Gitea Actions (`ci.yml` + `deploy.yml`) after pushing to `main`.

## Secrets & Environment

- `.env` has real secrets (WiFi, broker IPs) — never commit. See `.env.example` for schema.
- `arduino/common/secrets.py` and `arduino/arduino_secrets.h` are generated via `make generate-secrets` — gitignored.

## Deployment

- Docker images target `linux/arm64` via `docker buildx`. Local registry: `192.168.50.46:5000`.
- `make deploy-push` builds and pushes all images.
- Ansible in `deploy/` handles Pi configuration and docker-compose deployment.
- CI/CD: pushes to `main` trigger Gitea Actions for lint/test/build/deploy.

## Design Docs

Non-trivial features should have a design doc in `docs/plans/` before implementation.
