"""Main loop: read fuel sender, display gauge, publish to MQTT.

Runs after boot.py connects to WiFi. Reads fuel level through a
voltage divider circuit on GPIO36 (VP) and displays on a 2.42"
SSD1309 I2C OLED. Publishes fuel level to MQTT.
"""

import time

try:
    from machine import ADC, Pin, reset
    import network
except ImportError:
    ADC = None
    Pin = None
    reset = None

from config import (
    FUEL_ADC_PIN,
    R_REF,
    V_REF,
    FUEL_SENDER_FULL_OHMS,
    FUEL_SENDER_EMPTY_OHMS,
    POLL_INTERVAL,
    EMA_ALPHA,
    MQTT_TOPIC_PREFIX,
    DEBUG,
)
from fuel_sender import (
    adc_to_voltage,
    voltage_to_resistance,
    resistance_to_fuel_percent,
    ema_smooth,
)
import mqtt_client
from boot import connect_wifi


def setup_adc(pin_num):
    """Configure an ADC channel on the given GPIO pin."""
    adc = ADC(Pin(pin_num))
    adc.atten(ADC.ATTN_11DB)  # 0-3.6V range
    adc.width(ADC.WIDTH_12BIT)  # 0-4095
    return adc


def _topic(name):
    """Build full MQTT topic from prefix and name."""
    return "{}/{}".format(MQTT_TOPIC_PREFIX, name)


def main():
    """Main sensor loop."""
    print("Fuel gauge: starting")

    boot_count_reset = False

    # Set up ADC
    fuel_adc = setup_adc(FUEL_ADC_PIN)

    # Set up OLED display
    oled = None
    try:
        from display import init_display, render_fuel_gauge, render_error

        oled = init_display()
        print("OLED: display initialized")
    except Exception as e:
        print("OLED: init failed:", e)
        print("OLED: continuing without display")

    # Connect MQTT
    mqtt = None
    while mqtt is None:
        try:
            mqtt = mqtt_client.connect()
        except Exception as e:
            print("MQTT connect failed:", e)
            if oled:
                try:
                    render_error(oled, "MQTT fail")
                except Exception:
                    pass
            time.sleep(5)

    mqtt_client.publish_firmware_hash(mqtt)

    # Smoothed values (None = first reading)
    fuel_smoothed = None

    # Hardware watchdog -- resets ESP32 if main loop hangs
    try:
        from machine import WDT

        wdt = WDT(timeout=30000)  # 30 second timeout
    except (ImportError, Exception):
        wdt = None

    print("Fuel gauge: monitoring started")

    while True:
        try:
            # Reconnect MQTT if needed
            if mqtt is None:
                try:
                    mqtt = mqtt_client.connect()
                except Exception:
                    print("MQTT reconnect failed, will retry")
                    time.sleep(5)
                    continue

            # Check WiFi
            wlan = network.WLAN(network.STA_IF)
            wifi_ok = wlan.isconnected()
            if not wifi_ok:
                print("WiFi: disconnected, reconnecting...")
                connect_wifi()
                wifi_ok = wlan.isconnected()
                try:
                    mqtt = mqtt_client.connect()
                except Exception as e:
                    print("MQTT reconnect failed:", e)
                    time.sleep(POLL_INTERVAL)
                    continue

            # Process any pending status requests
            mqtt.check_msg()

            # Check for MQTT-triggered OTA update
            ota_result = mqtt_client.run_pending_ota()
            if ota_result == "updated":
                print("OTA: update applied, rebooting...")
                reset()

            # Read ADC
            fuel_raw = fuel_adc.read()
            fuel_voltage = adc_to_voltage(fuel_raw)

            # Convert voltage to resistance via voltage divider
            fuel_resistance = voltage_to_resistance(fuel_voltage, R_REF, V_REF)

            # Smooth resistance
            fuel_smoothed = ema_smooth(fuel_resistance, fuel_smoothed, EMA_ALPHA)

            # Convert to fuel percentage
            fuel_level = resistance_to_fuel_percent(
                fuel_smoothed, FUEL_SENDER_FULL_OHMS, FUEL_SENDER_EMPTY_OHMS
            )

            # Publish fuel level
            mqtt_client.publish(mqtt, _topic("fuel_level"), "{:.1f}".format(fuel_level))

            # Publish debug data for calibration
            if DEBUG:
                mqtt_client.publish(
                    mqtt, _topic("raw/voltage"), "{:.4f}".format(fuel_voltage)
                )
                mqtt_client.publish(
                    mqtt,
                    _topic("raw/resistance"),
                    "{:.1f}".format(fuel_smoothed),
                )

            # Update display
            mqtt_ok = mqtt is not None
            if oled:
                try:
                    debug_v = fuel_voltage if DEBUG else None
                    debug_r = fuel_smoothed if DEBUG else None
                    render_fuel_gauge(
                        oled,
                        fuel_level,
                        wifi_ok=wifi_ok,
                        mqtt_ok=mqtt_ok,
                        debug_voltage=debug_v,
                        debug_resistance=debug_r,
                    )
                except Exception as e:
                    print("OLED: render error:", e)

            if not boot_count_reset:
                from ota_update import reset_boot_count

                reset_boot_count()
                boot_count_reset = True

            if wdt:
                wdt.feed()

        except OSError as e:
            print("Error:", e)
            if wdt:
                wdt.feed()
            mqtt = None
            time.sleep(5)
            try:
                mqtt = mqtt_client.connect()
            except Exception:
                print("MQTT reconnect failed, will retry next loop")

        except Exception as e:
            print("Unexpected error:", e)
            time.sleep(10)
            reset()

        time.sleep(POLL_INTERVAL)


# Run
main()
