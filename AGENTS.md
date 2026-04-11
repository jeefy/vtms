# AGENTS.md — VTMS Project Conventions

## Git Workflow

- **Remote**: Push to `origin` (Gitea) only. The `github` remote is a manual mirror — never push to it.
- **Branch strategy**: Feature branches (`feat/`, `fix/`, `refactor/`) for anything beyond trivial single-commit changes. Small fixes can go directly on `main`.
- **Commit style**: Conventional commits with scope.
  - `feat(web): add telemetry overlay`
  - `fix(server): handle null session gracefully`
  - `refactor(client): extract GPS parser module`
  - `docs: add dashboard redesign plan`
  - `harden(server): add rate limiting`
- **After finishing work**: Always commit and push to Gitea (`git push origin`). Do NOT wait for explicit permission — commit-and-push is the default. Only skip if the user explicitly says not to.
- **Tests before commit**: Run the relevant `make` test/build targets before committing. Use `make ci` for full suite, or scoped targets:
  - Python client: `make client-lint client-test`
  - Python ingest: `make ingest-lint ingest-test`
  - Python SDR: `make sdr-lint sdr-test`
  - Node server: `make server-build server-test`
  - React web: `make web-build web-test`
  - ESP32: `make esp32-test`

## Project Structure

Monorepo with mixed languages. Know which tool chain applies where:

| Directory | Language | Package Manager | Linter/Formatter |
|-----------|----------|-----------------|------------------|
| `client/` | Python | uv | ruff |
| `ingest/` | Python | uv | ruff |
| `sdr/` | Python | uv | ruff |
| `server/` | TypeScript | pnpm | TypeScript strict |
| `web/` | TypeScript/React | pnpm | TypeScript strict |
| `arduino/` | MicroPython/C++ | — | — |
| `ota/` | Python | pip | — |
| `deploy/` | Ansible/YAML | — | — |

## Build & Test

- Always use `make` targets instead of raw commands. The Makefile is the source of truth.
- Python packages use `uv` — never use `pip` directly for client/ingest/sdr.
- Node packages use `pnpm` — never use `npm` or `yarn`.

## Design & Planning

- For non-trivial features (multi-component, new subsystem, architectural change), write a design doc in `docs/plans/` before implementing.
- Reference existing plans for context on past decisions.

## Secrets & Environment

- `.env` contains real secrets (WiFi passwords, broker IPs). Never commit it. Refer to `.env.example` for the schema.
- `arduino/common/secrets.py` and `arduino/arduino_secrets.h` are generated from `.env` via `make generate-secrets` — also gitignored.

## Deployment

- Target hardware: two Raspberry Pis (`car-pi` and `base-pi`).
- Docker images build for `linux/arm64`. The local registry is `192.168.50.46:5000`.
- Deployment is managed via Ansible in `deploy/`.
- **CI/CD**: Pushes to `main` trigger two Gitea Actions workflows (`.gitea/workflows/`):
  - `ci.yml` — Lint + type-check + test for client, sdr, server, and web.
  - `deploy.yml` — Builds arm64 Docker images, pushes to local registry, then deploys to both Pis via Ansible.
  - **After every push, monitor the Gitea Actions page** (`https://gitea.grizzlygeek.net/jeefy/vtms/actions`) for failures. Deploy failures may be infra-related (registry unreachable, SSH to Pis, QEMU emulation) rather than code issues.
