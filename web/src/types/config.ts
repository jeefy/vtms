import type { GaugeZone } from "./telemetry";
import type { FinishLine } from "./lap";

export interface GaugeConfigEntry {
  id: string;
  topic: string;
  label: string;
  min: number;
  max: number;
  unit: string;
  zones?: GaugeZone[];
  decimals?: number;
}

export interface MqttConfig {
  url: string;
  topicPrefix: string;
}

export interface GoProConfig {
  webrtcUrl: string;
}

export interface CameraConfig {
  /** WHEP endpoint URL for the webcam stream served by MediaMTX */
  whepUrl: string;
}

export interface SDRConfig {
  /** WebSocket URL for live PCM audio streaming */
  audioWsUrl: string;
}

export interface ServerConfig {
  /** Base URL of the VTMS API server (for playback, etc.) */
  url: string;
}

export interface CalibrationEntry {
  topic: string;       // e.g. "lemons/analog/fuel_level"
  offset: number;      // added after scaling: calibrated = (raw * scale) + offset
  scale: number;       // multiplied first
  clampMin?: number;   // optional lower bound
  clampMax?: number;   // optional upper bound
}

export interface AppConfig {
  mqtt: MqttConfig;
  gopro: GoProConfig;
  camera: CameraConfig;
  sdr: SDRConfig;
  server: ServerConfig;
  gauges: GaugeConfigEntry[];
  calibration?: CalibrationEntry[];
  /** Optional finish-line for GPS lap timing */
  finishLine?: FinishLine | null;
}
