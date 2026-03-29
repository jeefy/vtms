import type { GaugeZone } from "./telemetry";
import type { FinishLine } from "./lap";
import type { AlertRule } from "./alerts";
import type { StrategyConfig } from "./strategy";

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

export interface CameraConfig {
  /** WHEP endpoint URL for WebRTC stream (go2rtc) */
  whepUrl: string;
  /** MJPEG stream URL (go2rtc) */
  mjpegUrl: string;
  /** Video delivery mode */
  mode: "webrtc" | "mjpeg";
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
  camera: CameraConfig;
  sdr: SDRConfig;
  server: ServerConfig;
  gauges: GaugeConfigEntry[];
  calibration?: CalibrationEntry[];
  /** Optional finish-line for GPS lap timing */
  finishLine?: FinishLine | null;
  /** Configurable alert rules for the telemetry alert engine */
  alerts?: AlertRule[];
  /** Optional race strategy configuration overrides */
  strategy?: Partial<StrategyConfig>;
  /** Optional analysis / telemetry-sampling configuration */
  analysis?: {
    sampleChannels?: string[];
  };
}
