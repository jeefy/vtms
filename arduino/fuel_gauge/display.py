"""OLED display driver for fuel gauge.

Wraps the SSD1306-compatible driver (works with SSD1309 over I2C)
to render a fuel gauge UI on a 128x64 OLED.
"""

try:
    from machine import I2C, Pin
    import ssd1306
except ImportError:
    I2C = None
    Pin = None
    ssd1306 = None

from config import (
    I2C_SDA_PIN,
    I2C_SCL_PIN,
    I2C_FREQ,
    DISPLAY_WIDTH,
    DISPLAY_HEIGHT,
    DISPLAY_ADDR,
)


def init_display():
    """Initialize I2C and OLED display. Returns display object."""
    i2c = I2C(0, sda=Pin(I2C_SDA_PIN), scl=Pin(I2C_SCL_PIN), freq=I2C_FREQ)
    display = ssd1306.SSD1306_I2C(DISPLAY_WIDTH, DISPLAY_HEIGHT, i2c, addr=DISPLAY_ADDR)
    display.fill(0)
    display.show()
    return display


def render_fuel_gauge(
    display,
    fuel_percent,
    wifi_ok=True,
    mqtt_ok=True,
    debug_voltage=None,
    debug_resistance=None,
):
    """Render the fuel gauge UI on the OLED display.

    Layout (128x64):
      Row 0-10:  Status bar (WiFi/MQTT indicators)
      Row 14-30: Fuel label + large percentage text
      Row 34-50: Horizontal bar graph
      Row 54-63: Debug info (voltage/resistance) if provided
    """
    display.fill(0)

    # -- Status bar --
    wifi_str = "W:OK" if wifi_ok else "W:--"
    mqtt_str = "M:OK" if mqtt_ok else "M:--"
    display.text(wifi_str, 0, 0, 1)
    display.text(mqtt_str, 50, 0, 1)

    # -- Fuel percentage (centered) --
    pct_str = "{:.0f}%".format(fuel_percent)
    # 8px per char width, center on 128px display
    text_x = (DISPLAY_WIDTH - len(pct_str) * 8) // 2
    display.text(pct_str, text_x, 16, 1)

    # -- Label --
    display.text("FUEL", 0, 16, 1)

    # -- Bar graph --
    bar_x = 4
    bar_y = 34
    bar_w = 120
    bar_h = 14

    # Outline
    display.rect(bar_x, bar_y, bar_w, bar_h, 1)

    # Fill proportional to fuel level
    fill_w = int((bar_w - 4) * fuel_percent / 100.0)
    if fill_w > 0:
        display.fill_rect(bar_x + 2, bar_y + 2, fill_w, bar_h - 4, 1)

    # -- Debug info --
    if debug_voltage is not None:
        display.text("V:{:.2f}".format(debug_voltage), 0, 54, 1)
    if debug_resistance is not None:
        display.text("R:{:.0f}".format(debug_resistance), 68, 54, 1)

    display.show()


def render_error(display, message):
    """Render an error message on the display."""
    display.fill(0)
    display.text("ERROR", 34, 20, 1)
    # Truncate message to fit display (16 chars at 8px each)
    if len(message) > 16:
        message = message[:16]
    display.text(message, 0, 36, 1)
    display.show()
