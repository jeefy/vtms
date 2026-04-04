"""Configuration for ESP32 fuel gauge firmware."""

# WiFi networks — loaded from generated secrets module (see .env)
try:
    from secrets import WIFI_NETWORKS, MQTT_BROKER, MQTT_PORT, OTA_SERVER
except ImportError:
    print("ERROR: secrets.py missing — run 'make generate-secrets'")
    WIFI_NETWORKS = []
    MQTT_BROKER = "192.168.50.24"
    MQTT_PORT = 1883
    OTA_SERVER = "100.84.179.100:8266"

WIFI_CONNECT_TIMEOUT = 15  # seconds per SSID attempt

# MQTT
MQTT_CLIENT_PREFIX = "esp32-fuel-gauge"
MQTT_TOPIC_PREFIX = "lemons/fuel"

# ADC pin (ADC1 only — ADC2 unavailable when WiFi active)
FUEL_ADC_PIN = 36  # GPIO36, ADC1_CH0 (VP)

# I2C pins for OLED display
I2C_SDA_PIN = 21  # GPIO21 (default ESP32 SDA)
I2C_SCL_PIN = 22  # GPIO22 (default ESP32 SCL)
I2C_FREQ = 400000  # 400kHz

# OLED display (SSD1309, 128x64, I2C)
DISPLAY_WIDTH = 128
DISPLAY_HEIGHT = 64
DISPLAY_ADDR = 0x3C

# ESP32 ADC reference voltage
V_REF = 3.3

# Voltage divider circuit
# 3.3V → R_REF → ADC junction → R_sender → GND
# V_adc = V_REF * R_sender / (R_REF + R_sender)
R_REF = 100.0  # reference resistor in ohms

# Fuel sender calibration (2004 Honda Accord)
FUEL_SENDER_FULL_OHMS = 20.0  # resistance at full tank
FUEL_SENDER_EMPTY_OHMS = 790.0  # resistance at empty tank

# Smoothing (exponential moving average)
EMA_ALPHA = 0.3  # weight for new readings (0-1, higher = less smoothing)

# Timing
POLL_INTERVAL = 1  # seconds between sensor reads

# Debug mode (publishes raw voltages and resistance for calibration)
DEBUG = True

# OTA
DEVICE_TYPE = "fuel_gauge"
