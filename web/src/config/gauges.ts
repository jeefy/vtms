import type { AppConfig, GaugeConfigEntry, MqttConfig, CameraConfig, SDRConfig, ServerConfig } from "../types/config";

export const defaultGaugeConfig: GaugeConfigEntry[] = [
  {
    id: "rpm",
    topic: "lemons/RPM",
    label: "RPM",
    min: 0,
    max: 8000,
    unit: "rpm",
    zones: [
      { from: 0, to: 5000, color: "#4ade80" },
      { from: 5000, to: 6500, color: "#facc15" },
      { from: 6500, to: 8000, color: "#ef4444" },
    ],
  },
  {
    id: "speed",
    topic: "lemons/SPEED",
    label: "Speed",
    min: 0,
    max: 200,
    unit: "km/h",
    zones: [{ from: 0, to: 200, color: "#4ade80" }],
  },
  {
    id: "coolant",
    topic: "lemons/COOLANT_TEMP",
    label: "Coolant",
    min: 0,
    max: 130,
    unit: "\u00b0C",
    zones: [
      { from: 0, to: 50, color: "#60a5fa" },
      { from: 50, to: 100, color: "#4ade80" },
      { from: 100, to: 115, color: "#facc15" },
      { from: 115, to: 130, color: "#ef4444" },
    ],
  },
  {
    id: "oil_temp",
    topic: "lemons/OIL_TEMP",
    label: "Oil Temp",
    min: 0,
    max: 150,
    unit: "\u00b0C",
    zones: [
      { from: 0, to: 60, color: "#60a5fa" },
      { from: 60, to: 120, color: "#4ade80" },
      { from: 120, to: 135, color: "#facc15" },
      { from: 135, to: 150, color: "#ef4444" },
    ],
  },
  {
    id: "throttle",
    topic: "lemons/THROTTLE_POS",
    label: "Throttle",
    min: 0,
    max: 100,
    unit: "%",
    zones: [{ from: 0, to: 100, color: "#4ade80" }],
  },
  {
    id: "load",
    topic: "lemons/ENGINE_LOAD",
    label: "Load",
    min: 0,
    max: 100,
    unit: "%",
    zones: [
      { from: 0, to: 70, color: "#4ade80" },
      { from: 70, to: 90, color: "#facc15" },
      { from: 90, to: 100, color: "#ef4444" },
    ],
  },
];

export const defaultMqttConfig: MqttConfig = {
  url: import.meta.env.VITE_MQTT_URL ?? "ws://192.168.50.24:9090",
  topicPrefix: "lemons/",
};

export const defaultCameraConfig: CameraConfig = {
  whepUrl: import.meta.env.VITE_CAMERA_WHEP_URL ?? "http://localhost:1984/api/webrtc?src=cam",
  mjpegUrl: import.meta.env.VITE_CAMERA_MJPEG_URL ?? "http://localhost:1984/api/stream.mjpeg?src=cam",
  mode: (import.meta.env.VITE_CAMERA_MODE as "webrtc" | "mjpeg") ?? "webrtc",
};

export const defaultSDRConfig: SDRConfig = {
  audioWsUrl: import.meta.env.VITE_SDR_AUDIO_WS_URL ?? "ws://localhost:9003",
};

export const defaultServerConfig: ServerConfig = {
  url: import.meta.env.VITE_SERVER_URL ?? "http://localhost:3001",
};

export const defaultAppConfig: AppConfig = {
  mqtt: defaultMqttConfig,
  camera: defaultCameraConfig,
  sdr: defaultSDRConfig,
  server: defaultServerConfig,
  gauges: defaultGaugeConfig,
  finishLine: null,
};
