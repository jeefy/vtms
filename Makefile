WHOAMI   := $(shell whoami)
REGISTRY ?= 192.168.50.46:5000

# ── Python (client) ────────────────────────────────────
.PHONY: client-install client-test client-lint client-format client-run

client-install:
	cd client && uv sync

client-test:
	cd client && uv run pytest tests/ -v

client-test-cov:
	cd client && uv run pytest tests/ -v --cov=vtms_client --cov-report=term-missing

client-lint:
	cd client && uv run ruff check src/ tests/

client-format:
	cd client && uv run ruff format src/ tests/

client-run:
	cd client && uv run vtms-client

# ── Python (ingest) ────────────────────────────────────
.PHONY: ingest-install ingest-run ingest-test ingest-test-cov ingest-lint

ingest-install:
	cd ingest && uv sync

ingest-run:
	cd ingest && uv run vtms-ingest

ingest-test:
	cd ingest && uv run pytest tests/ -v

ingest-test-cov:
	cd ingest && uv run pytest tests/ -v --cov=vtms_ingest --cov-report=term-missing

ingest-lint:
	cd ingest && uv run ruff check src/ tests/

# ── Python (sdr) ───────────────────────────────────────
.PHONY: sdr-install sdr-test sdr-lint sdr-run

sdr-install:
	cd sdr && uv sync

sdr-test:
	cd sdr && uv run pytest tests/ -v

sdr-lint:
	cd sdr && uv run ruff check src/ tests/

sdr-run:
	cd sdr && uv run vtms-sdr --help

# ── Python (lemons) ────────────────────────────────────
.PHONY: lemons-install lemons-scrape lemons-serve lemons-lint lemons-test

lemons-install:
	cd lemons && uv sync

lemons-scrape:
	cd lemons && uv run lemons-scrape

lemons-serve:
	cd lemons && uv run lemons-serve

lemons-lint:
	cd lemons && uv run ruff check src/ tests/

lemons-test:
	cd lemons && uv run pytest tests/ -v

# ── Python (gopro-dump) ──────────────────────────────────
.PHONY: gopro-dump-install gopro-dump-test gopro-dump-lint gopro-dump-format gopro-dump-run

gopro-dump-install:
	cd gopro-dump && uv sync

gopro-dump-test:
	cd gopro-dump && uv run pytest tests/ -v

gopro-dump-lint:
	cd gopro-dump && uv run ruff check src/ tests/

gopro-dump-format:
	cd gopro-dump && uv run ruff format src/ tests/

gopro-dump-run:
	cd gopro-dump && uv run vtms-gopro-dump --help

# ── Node (server + web) ───────────────────────────────
.PHONY: node-install server-build server-dev web-build web-dev

node-install:
	pnpm install

server-build: node-install
	pnpm --filter vtms-server build

server-dev:
	pnpm --filter vtms-server dev

web-build: node-install
	pnpm --filter web build

web-dev:
	pnpm --filter web dev

web-test:
	pnpm --filter web test:unit

server-test:
	pnpm --filter vtms-server test

# ── Docker images ──────────────────────────────────────
.PHONY: image-client image-sdr image-web image-ingest image-client-push image-sdr-push image-web-push image-ingest-push

image-client:
	docker buildx build --network=host --platform linux/arm64 -t $(REGISTRY)/vtms:latest --load client/

image-client-push: image-client
	skopeo copy --dest-tls-verify=false docker-daemon:$(REGISTRY)/vtms:latest docker://$(REGISTRY)/vtms:latest

image-sdr:
	docker buildx build --network=host --platform linux/amd64 -t $(REGISTRY)/vtms-sdr:latest --load sdr/

image-sdr-push: image-sdr
	skopeo copy --dest-tls-verify=false docker-daemon:$(REGISTRY)/vtms-sdr:latest docker://$(REGISTRY)/vtms-sdr:latest

image-web:
	docker buildx build --network=host --platform linux/amd64 -f Dockerfile.web -t $(REGISTRY)/vtms-web:latest --load .

image-web-push: image-web
	skopeo copy --dest-tls-verify=false docker-daemon:$(REGISTRY)/vtms-web:latest docker://$(REGISTRY)/vtms-web:latest

image-ota:
	docker buildx build --network=host --platform linux/arm64 -f Dockerfile.ota -t $(REGISTRY)/vtms-ota:latest --load .

image-ota-push: image-ota
	skopeo copy --dest-tls-verify=false docker-daemon:$(REGISTRY)/vtms-ota:latest docker://$(REGISTRY)/vtms-ota:latest

image-ingest:
	docker buildx build --network=host --platform linux/amd64 -t $(REGISTRY)/vtms-ingest:latest --load ingest/

image-ingest-push: image-ingest
	skopeo copy --dest-tls-verify=false docker-daemon:$(REGISTRY)/vtms-ingest:latest docker://$(REGISTRY)/vtms-ingest:latest

deploy-push: image-client-push image-sdr-push image-web-push image-ota-push image-ingest-push
	@echo "All images pushed to $(REGISTRY)"

# ── CI helpers ─────────────────────────────────────────
.PHONY: ci-client ci-sdr ci-lemons ci-node ci test lint

ci-client: client-lint client-test
ci-sdr: sdr-lint sdr-test
ci-lemons: lemons-lint lemons-test
ci-node: server-build web-build
ci-gopro-dump: gopro-dump-lint gopro-dump-test
ci: ci-client ci-sdr ci-gopro-dump ci-node ingest-test web-test server-test

test: client-test sdr-test esp32-test ota-test ingest-test web-test server-test lemons-test gopro-dump-test
lint: client-lint sdr-lint ingest-lint lemons-lint gopro-dump-lint

# ── ESP32 MicroPython Devices ──────────────────────────
.PHONY: esp32-test flash-micropython monitor-esp32
.PHONY: flash-analog-sensors flash-thermoprobe flash-temp-sensor flash-led-controller flash-fuel-gauge
.PHONY: flash-fresh-analog-sensors flash-fresh-thermoprobe flash-fresh-temp-sensor flash-fresh-led-controller flash-fresh-fuel-gauge

MICROPYTHON_VERSION ?= v1.25.0
MICROPYTHON_DATE   ?= 20250415
MICROPYTHON_FW     := .cache/ESP32_GENERIC-$(MICROPYTHON_DATE)-$(MICROPYTHON_VERSION).bin
ESP_PORT           ?= auto

# When ESP_PORT is "auto", let mpremote auto-detect; otherwise connect explicitly.
ifeq ($(ESP_PORT),auto)
  MPREMOTE       := mpremote
  ESPTOOL_PORT   :=
else
  MPREMOTE       := mpremote connect $(ESP_PORT)
  ESPTOOL_PORT   := --port $(ESP_PORT)
endif

# ── OTA Server ─────────────────────────────────────────
.PHONY: ota-test

ota-test:
	cd ota && python -m pytest tests/ -v

esp32-test:
	cd arduino/common && python -m pytest tests/ -v
	cd arduino/analog_sensors && python -m pytest tests/ -v
	cd arduino/thermoprobe && python -m pytest tests/ -v
	cd arduino/temp_sensor && python -m pytest tests/ -v
	cd arduino/led_controller && python -m pytest tests/ -v
	cd arduino/fuel_gauge && python -m pytest tests/ -v

# ── Firmware download & initial flash ─────────────────
$(MICROPYTHON_FW):
	@mkdir -p .cache
	curl -fSL -o $@ https://micropython.org/resources/firmware/ESP32_GENERIC-$(MICROPYTHON_DATE)-$(MICROPYTHON_VERSION).bin

flash-micropython: $(MICROPYTHON_FW)
	esptool.py --chip esp32 $(ESPTOOL_PORT) erase_flash
	esptool.py --chip esp32 $(ESPTOOL_PORT) write_flash -z 0x1000 $(MICROPYTHON_FW)
	@echo "Waiting for device to complete first boot…"
	@sleep 5
	$(MPREMOTE) mip install umqtt.robust

# ── Secrets generation ────────────────────────────────
generate-secrets: .env ## Generate secrets files for Arduino/MicroPython from .env
	@echo "Generating arduino/common/secrets.py from .env …"
	@. ./.env && printf '"""Device secrets — generated from .env, do NOT commit."""\n\nWIFI_NETWORKS = [\n    ("%s", "%s"),\n    ("%s", "%s"),\n]\n\nMQTT_BROKER = "%s"\nMQTT_PORT = %s\nOTA_SERVER = "%s"\n' \
		"$$WIFI_SSID_1" "$$WIFI_PASSWORD_1" \
		"$$WIFI_SSID_2" "$$WIFI_PASSWORD_2" \
		"$$MQTT_BROKER" "$$MQTT_PORT" "$$OTA_SERVER" \
		> arduino/common/secrets.py
	@echo "Generating arduino/arduino_secrets.h from .env …"
	@. ./.env && printf '#ifndef ARDUINO_SECRETS_H\n#define ARDUINO_SECRETS_H\n#define SECRET_WIFI_SSID "%s"\n#define SECRET_WIFI_PASS "%s"\n#endif\n' \
		"$$WIFI_SSID_2" "$$WIFI_PASSWORD_2" \
		> arduino/arduino_secrets.h
	@echo "Done.  Files are gitignored — do not commit them."

# ── Stage & flash helpers ─────────────────────────────
# Usage: $(call stage-common) copies shared modules into .flash-stage/
define stage-common
	@rm -rf .flash-stage && mkdir -p .flash-stage
	@cp arduino/common/boot.py arduino/common/mqtt_client.py \
	    arduino/common/ota_update.py arduino/common/secrets.py \
	    .flash-stage/
endef

# Copies staged files to device, resets boot count, resets, and cleans up
define flash-staged
	@printf '0' > .flash-stage/_boot_count
	$(MPREMOTE) cp .flash-stage/* : + reset
	@rm -rf .flash-stage
endef

flash-analog-sensors: generate-secrets
	$(call stage-common)
	@cp arduino/common/adc_utils.py .flash-stage/
	@cp arduino/analog_sensors/config.py arduino/analog_sensors/sensors.py \
	    arduino/analog_sensors/main.py .flash-stage/
	$(call flash-staged)

flash-thermoprobe: generate-secrets
	$(call stage-common)
	@cp arduino/thermoprobe/config.py arduino/thermoprobe/max6675.py \
	    arduino/thermoprobe/main.py .flash-stage/
	$(call flash-staged)

flash-temp-sensor: generate-secrets
	$(call stage-common)
	@cp arduino/common/adc_utils.py .flash-stage/
	@cp arduino/temp_sensor/config.py arduino/temp_sensor/sensors.py \
	    arduino/temp_sensor/main.py .flash-stage/
	$(call flash-staged)

flash-led-controller: generate-secrets
	$(call stage-common)
	@cp arduino/led_controller/config.py arduino/led_controller/led_logic.py \
	    arduino/led_controller/main.py .flash-stage/
	$(call flash-staged)

flash-fuel-gauge: generate-secrets
	$(call stage-common)
	@cp arduino/common/adc_utils.py .flash-stage/
	@cp arduino/fuel_gauge/config.py arduino/fuel_gauge/fuel_sender.py \
	    arduino/fuel_gauge/display.py arduino/fuel_gauge/main.py .flash-stage/
	$(call flash-staged)

# ── From-scratch targets (blank chip → running device) ─
flash-fresh-analog-sensors: flash-micropython flash-analog-sensors
flash-fresh-thermoprobe:    flash-micropython flash-thermoprobe
flash-fresh-temp-sensor:    flash-micropython flash-temp-sensor
flash-fresh-led-controller: flash-micropython flash-led-controller
flash-fresh-fuel-gauge:     flash-micropython
	$(MPREMOTE) mip install ssd1306
	$(MAKE) flash-fuel-gauge

monitor-esp32:
	$(MPREMOTE) repl
