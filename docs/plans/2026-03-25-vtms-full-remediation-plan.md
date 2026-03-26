# VTMS Full Remediation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Fix reliability, performance, and missing features across the entire VTMS stack — web dashboard, Express server, MQTT ingest pipeline, SDR, ESP32/OTA, CI, and infrastructure.

**Architecture:** Work is organized into 7 phases, starting with test infrastructure (Phase 0) so every subsequent change is backed by tests. Phases proceed from foundational fixes (ingest rewrite, server hardening) through web feature buildout (lap timer, historical playback, gauge improvements) to CI/deploy automation.

**Tech Stack:** TypeScript + React 19 + Vite + Vitest (web), TypeScript + Express 5 + Vitest (server), Python 3.11 + pytest (ingest, client, OTA, SDR), MicroPython (ESP32), Ansible/Jinja2 (deploy), GitHub Actions (CI).

---

## Key Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Telemetry payload format | JSON `{"value": X, "ts": T}` | Extensible, self-describing, replaces pipe-delimited strings |
| Lap timer | GPS geofence auto-lap (keep in scope) | Core racing feature, not deferrable |
| Remediation scope | Everything including SDR/ESP32/CI | Full stack quality pass |
| Ingest approach | Proper rewrite | Current code too incomplete for incremental fixes |
| Web scope | Full feature buildout | Missing racing features need adding alongside fixes |

---

## Phase 0: Test Infrastructure

Add unit test frameworks to web/, server/, and ingest/ so every subsequent phase can be TDD.

### Task 0.1: Add Vitest to web/

**Files:**
- Create: `web/vitest.config.ts`
- Modify: `web/package.json` (add devDeps + script)
- Modify: `web/tsconfig.json` (add test config reference)
- Create: `web/tsconfig.test.json`
- Create: `web/src/__tests__/smoke.test.ts`

**Step 1:** Install vitest and testing-library

```bash
pnpm --filter web add -D vitest @testing-library/react @testing-library/jest-dom jsdom @testing-library/user-event
```

**Step 2:** Create `web/vitest.config.ts`

```ts
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: [],
  },
});
```

**Step 3:** Create `web/tsconfig.test.json`

```json
{
  "compilerOptions": {
    "tsBuildInfoFile": "./node_modules/.tmp/tsconfig.test.tsbuildinfo",
    "target": "ES2023",
    "lib": ["ES2023", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "types": ["vitest/globals", "node"],
    "skipLibCheck": true,
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "verbatimModuleSyntax": true,
    "moduleDetection": "force",
    "noEmit": true,
    "jsx": "react-jsx",
    "strict": true
  },
  "include": ["src/**/*.test.ts", "src/**/*.test.tsx"]
}
```

**Step 4:** Add `tsconfig.test.json` reference to `web/tsconfig.json`

```json
{
  "files": [],
  "references": [
    { "path": "./tsconfig.app.json" },
    { "path": "./tsconfig.node.json" },
    { "path": "./tsconfig.test.json" }
  ]
}
```

**Step 5:** Add `test:unit` script to `web/package.json`

```json
"test:unit": "vitest run",
"test:unit:watch": "vitest"
```

**Step 6:** Create smoke test `web/src/__tests__/smoke.test.ts`

```ts
import { describe, it, expect } from "vitest";

describe("smoke", () => {
  it("runs vitest successfully", () => {
    expect(1 + 1).toBe(2);
  });
});
```

**Step 7:** Verify

```bash
pnpm --filter web test:unit
```

Expected: 1 test passes.

**Commit:** `chore(web): add Vitest unit test infrastructure`

---

### Task 0.2: Add Vitest to server/

**Files:**
- Create: `server/vitest.config.ts`
- Modify: `server/package.json` (add devDeps + script)
- Create: `server/src/__tests__/smoke.test.ts`

**Step 1:** Install vitest

```bash
pnpm --filter vtms-server add -D vitest
```

**Step 2:** Create `server/vitest.config.ts`

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
  },
});
```

**Step 3:** Add `test` script to `server/package.json`

```json
"test": "vitest run",
"test:watch": "vitest"
```

**Step 4:** Create smoke test `server/src/__tests__/smoke.test.ts`

```ts
import { describe, it, expect } from "vitest";

describe("smoke", () => {
  it("runs vitest successfully", () => {
    expect(true).toBe(true);
  });
});
```

**Step 5:** Verify

```bash
pnpm --filter vtms-server test
```

Expected: 1 test passes.

**Commit:** `chore(server): add Vitest test infrastructure`

---

### Task 0.3: Create ingest test scaffold

**Files:**
- Create: `ingest/tests/__init__.py`
- Create: `ingest/tests/conftest.py`
- Create: `ingest/tests/test_smoke.py`

**Step 1:** Create `ingest/tests/__init__.py` (empty)

**Step 2:** Create `ingest/tests/conftest.py`

```python
"""Shared test fixtures for ingest tests."""
```

**Step 3:** Create smoke test `ingest/tests/test_smoke.py`

```python
"""Smoke test to verify pytest runs."""


def test_smoke():
    assert 1 + 1 == 2
```

**Step 4:** Verify

```bash
cd ingest && uv run pytest tests/ -v
```

Expected: 1 test passes.

**Commit:** `chore(ingest): add pytest test scaffold`

---

### Task 0.4: Add test targets to Makefile

**Files:**
- Modify: `Makefile` (add ingest-test, web-test, server-test targets; update `test` and `ci` targets)

Add after the existing `ingest-run` target:

```makefile
ingest-test:
	cd ingest && uv run pytest tests/ -v

ingest-test-cov:
	cd ingest && uv run pytest tests/ -v --cov=vtms_ingest --cov-report=term-missing

ingest-lint:
	cd ingest && uv run ruff check src/ tests/
```

Add after the existing `web-dev` target:

```makefile
web-test:
	pnpm --filter web test:unit

server-test:
	pnpm --filter vtms-server test
```

Update the umbrella targets:

```makefile
test: client-test sdr-test esp32-test ota-test ingest-test web-test server-test
lint: client-lint sdr-lint ingest-lint
ci: ci-client ci-sdr ci-node ingest-test web-test server-test
```

**Step 5:** Verify

```bash
make ingest-test
make web-test
make server-test
```

Expected: All pass.

**Commit:** `chore: add ingest/web/server test targets to Makefile`

---

## Phase 1: Code Review Remediation (from existing plan)

Execute all tasks from `docs/plans/2026-03-24-code-review-remediation.md`:
- Task 0.1-0.2: OTA path traversal fix
- Task 1.1-1.2: MQTT config env-driven (client + ingest)
- Task 2.1: Ingest MQTT scoping + DB reconnect
- Task 3.1-3.4: Web frontend fixes (API URL, NaN guards, SDR topic exclusion, parseFloat)
- Task 4.1-4.3: Express server hardening (body limit, CORS, config merge)

---

## Phase 2: Ingest Pipeline Rewrite

### Task 2.1: Define the new ingest schema

Design the PostgreSQL schema for JSON-format telemetry with proper timestamps, session tracking, and indexing.

### Task 2.2: Implement MQTT → PostgreSQL pipeline with proper error handling

- Structured logging (replace print statements)
- Connection pooling for PostgreSQL
- Batch inserts with configurable flush interval
- Dead-letter handling for unparseable messages
- Health check endpoint

### Task 2.3: Add Dockerfile for ingest

Currently missing. Create a proper multi-stage Dockerfile.

### Task 2.4: Add ingest to deploy pipeline

Wire into Ansible roles and docker-compose templates.

---

## Phase 3: Web Dashboard — Performance & Architecture

### Task 3.1: Shared MQTT context

Extract MQTT connection management into a React context so useTelemetry, useSDR, and future hooks share a single connection.

### Task 3.2: Telemetry data layer optimization

- Reduce unnecessary re-renders (memoization, useRef for high-frequency data)
- Implement proper data windowing for trail/history

### Task 3.3: JSON payload parsing

Update all MQTT message handlers to parse the new JSON `{"value": X, "ts": T}` format.

---

## Phase 4: Web Dashboard — Racing Features

### Task 4.1: Lap Timer with GPS Geofence

- Define start/finish line as GPS coordinate pair
- Auto-detect lap crossings using geofence intersection
- Display current lap time, best lap, lap delta
- Lap history table

### Task 4.2: Historical Data Playback

- Session list/selector
- Timeline scrubber
- Replay telemetry at variable speed
- Overlay historical data on gauges

### Task 4.3: Gauge Improvements

- Configurable gauge ranges and warning zones
- Min/max/avg tracking per session
- Peak hold indicators

### Task 4.4: DTC (Diagnostic Trouble Code) Display

- Parse and display OBD-II diagnostic codes
- Clear codes via MQTT command
- Code lookup/description

---

## Phase 5: SDR & ESP32 Improvements

### Task 5.1: SDR reliability

- Reconnection handling for RTL-SDR device disconnects
- Graceful degradation when hardware unavailable

### Task 5.2: ESP32 OTA improvements

- Verify OTA path traversal fix from Phase 1
- Add firmware version reporting to dashboard
- OTA status/progress display in web UI

### Task 5.3: ESP32 sensor calibration

- Configurable calibration curves per sensor
- Calibration UI in settings

---

## Phase 6: CI/CD & Deploy

### Task 6.1: GitHub Actions CI pipeline

- Run all test suites on PR
- Type checking for web and server
- Lint for Python subsystems
- Build verification

### Task 6.2: Docker image build automation

- Automated image builds on merge to main
- Push to registry

### Task 6.3: Deploy automation

- Ansible playbook improvements
- Rolling update support
- Health check verification post-deploy

---

## Phase Summary

| Phase | Focus | Depends On |
|---|---|---|
| 0 | Test infrastructure | — |
| 1 | Code review fixes | Phase 0 |
| 2 | Ingest rewrite | Phase 0 |
| 3 | Web architecture | Phase 1 |
| 4 | Racing features | Phase 3 |
| 5 | SDR/ESP32 | Phase 1 |
| 6 | CI/Deploy | Phases 1-5 |

Phases 1, 2, and the early parts of 3 can proceed in parallel after Phase 0.
