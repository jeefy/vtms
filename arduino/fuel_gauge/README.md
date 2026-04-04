# ESP32 Fuel Gauge

MicroPython firmware for an ESP32 that reads a fuel sending unit through a
voltage divider circuit and displays the fuel level on a 2.42" SSD1309 OLED,
while publishing readings to MQTT.

## Hardware

- **Board:** ESP32 WROOM-32
- **Display:** 2.42" 128x64 SSD1309 I2C OLED module
- **Fuel sender:** Stock 2004 Honda Accord fuel sending unit (20Ω full, 790Ω empty)
- **Reference resistor:** 100Ω (1% tolerance recommended)

### Circuit

The fuel sender is a variable resistor whose resistance changes with fuel
level (low resistance = full, high resistance = empty). A voltage divider
converts this resistance into a voltage the ESP32 ADC can read.

**Voltage divider formula:**
`V_adc = V_ref × R_sender / (R_ref + R_sender)`

| Tank state | R_sender | V_adc calculation            | Result    |
|------------|----------|------------------------------|-----------|
| Full       | 20 Ω     | 3.3 × 20 / (100 + 20)       | **0.55V** |
| Half (~400Ω)| 400 Ω  | 3.3 × 400 / (100 + 400)     | **2.64V** |
| Empty      | 790 Ω    | 3.3 × 790 / (100 + 790)     | **2.93V** |

### Wiring

```
                         ESP32 WROOM-32
                        ┌──────────────┐
                  3.3V ─┤ 3V3      GND ├─── GND bus
                        │              │
          ADC input ────┤ GPIO36 (VP)  │
                        │              │
     I2C data bus ──────┤ GPIO21 (SDA) │
     I2C clock ─────────┤ GPIO22 (SCL) │
                        └──────────────┘


  ── Voltage Divider (fuel sender reading) ──────────────────────

      ESP32 3V3                                          GND bus
         │                                                  │
         │    ┌────────────┐         ┌────────────────┐     │
         ├────┤ R_REF      ├────┬────┤ Fuel Sender    ├─────┤
         │    │ 100Ω (1%)  │    │    │ (20Ω–790Ω)    │     │
         │    └────────────┘    │    └────────────────┘     │
         │                      │                            │
         │               ESP32 GPIO36                        │
         │               (ADC1_CH0, VP)                      │
         │                                                   │
         │    The ADC reads the voltage at this              │
         │    junction. Higher fuel = lower R_sender         │
         │    = lower voltage. Lower fuel = higher           │
         │    R_sender = higher voltage.                     │
         │                                                   │


  ── OLED Display (SSD1309, 2.42", I2C) ────────────────────

      ┌───────────────────┐
      │  SSD1309 OLED     │
      │  128×64 I2C       │
      │                   │
      │  VCC ─────────────┼──── ESP32 3V3
      │  GND ─────────────┼──── ESP32 GND
      │  SDA ─────────────┼──── ESP32 GPIO21
      │  SCL ─────────────┼──── ESP32 GPIO22
      └───────────────────┘


  ── Complete Pin Summary ───────────────────────────────────

      ESP32 Pin       → Connection          → Notes
      ─────────────────────────────────────────────────────
      3V3             → R_REF + OLED VCC    → 3.3V power rail
      GND             → Fuel sender + OLED  → Common ground
      GPIO36 (VP)     → Voltage divider mid → ADC1 (WiFi-safe)
      GPIO21          → OLED SDA            → I2C data
      GPIO22          → OLED SCL            → I2C clock (400kHz)
```

**Important notes:**
- GPIO36 (VP) is on **ADC1** — this is required because ADC2 pins are
  unavailable when WiFi is active.
- The 100Ω reference resistor should be **1% tolerance** for accurate readings.
- The fuel sender connects between the voltage divider junction and **GND**
  (not between 3.3V and the junction).

## Files

| File | Purpose |
|------|---------|
| `config.py` | WiFi, MQTT, ADC/I2C pins, fuel sender calibration values |
| `fuel_sender.py` | Pure-math conversion (voltage → resistance → fuel %) |
| `display.py` | OLED display rendering (fuel gauge UI) |
| `main.py` | Main loop: read, smooth, display, publish |
| `tests/test_fuel_sender.py` | Host-side pytest tests for conversion math |
| `../common/boot.py` | WiFi connection and OTA update check on startup |
| `../common/mqtt_client.py` | MQTT wrapper using `umqtt.robust` |
| `../common/ota_update.py` | Over-the-air firmware update client |
| `../common/adc_utils.py` | ADC raw count to voltage conversion |

## Setup

### 1. Flash MicroPython and install libraries (one-time)

```bash
pip install esptool mpremote
make flash-fresh-fuel-gauge
```

This flashes MicroPython firmware, installs `umqtt.robust` and `ssd1306`
(SSD1309-compatible) libraries, generates secrets, and copies device files.

### 2. Deploy firmware only (MicroPython already installed)

```bash
make flash-fuel-gauge
```

### 3. Monitor serial output

```bash
make monitor-esp32
```

## Testing

Run fuel sender conversion tests on the host:

```bash
make esp32-test
```

## Calibration

1. Set `DEBUG = True` in `config.py` (default)
2. Deploy and subscribe to raw readings:
   ```bash
   mosquitto_sub -h 192.168.50.24 -t "lemons/fuel/#" -v
   ```
3. Record voltages/resistances at known fuel states (full, half, empty)
4. Update `FUEL_SENDER_FULL_OHMS` and `FUEL_SENDER_EMPTY_OHMS` in `config.py`
5. Re-deploy: `make flash-fuel-gauge`
6. Set `DEBUG = False` once calibration is complete

### Default calibration (2004 Honda Accord)

| Tank state | Sender resistance | Expected ADC voltage (R_REF=100Ω) |
|-----------|-------------------|-----------------------------------|
| Full | 20Ω | 0.55V |
| Empty | 790Ω | 2.93V |

## MQTT Topics

| Topic | Payload | Units |
|-------|---------|-------|
| `lemons/fuel/fuel_level` | `0.0` - `100.0` | percent |
| `lemons/fuel/raw/voltage` | raw ADC voltage | volts (debug) |
| `lemons/fuel/raw/resistance` | smoothed resistance | ohms (debug) |

## OTA Updates

At boot, the device connects to WiFi and checks for firmware updates from the
OTA server running on the car-pi. See the [main arduino README](../README.md)
for details on the OTA process.
