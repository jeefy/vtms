/** SDR session status as published to MQTT */
export type SDRStatus = "recording" | "stopped" | "offline" | "reconnecting";

/** SDR state assembled from `{prefix}sdr/state/#` MQTT topics */
export interface SDRState {
  /** Current tuned frequency in Hz */
  freq: number | null;
  /** Modulation type (e.g. "fm", "am", "ssb") */
  mod: string | null;
  /** Receiver gain setting */
  gain: number | string | null;
  /** Squelch threshold in dB */
  squelch_db: number | null;
  /** Session status */
  status: SDRStatus;
  /** Signal power in dB (debounced to 5 Hz by MQTT bridge) */
  signal_power: number | null;
  /** PPM correction */
  ppm: number | null;
  /** Whether the SDR is currently recording */
  recording: boolean;
  /** Whether signal is above squelch threshold */
  squelch_open: boolean;
  /** Autotune status message (e.g. "Analyzing..." or result summary) */
  autotune_status: string | null;
  /** Audio source: "k1pro" for USB audio interface, "sdr" for RTL-SDR */
  audio_source: "k1pro" | "sdr" | null;
}

/** A single transcription line from the SDR session */
export interface TranscriptionLine {
  /** Transcribed text */
  text: string;
  /** Timestamp when received (ms since epoch) */
  timestamp: number;
}

/** Control actions that can be published to `{prefix}sdr/control/{action}` */
export type SDRControlAction =
  | "set_freq"
  | "set_squelch"
  | "set_gain"
  | "set_ppm"
  | "set_mod"
  | "set_recording"
  | "set_config"
  | "set_tx_enabled"
  | "autotune";

export interface ScanResultItem {
  frequency_hz: number;
  frequency_str: string;
  power_db: number;
  active: boolean;
  active_count?: number;
  total_passes?: number;
  score?: number;
  status?: string;
}

export type ScanMode = "active" | "clear" | "recommend";

export interface ScanConfig {
  mode: ScanMode;
  start_hz: number;
  end_hz: number;
  step_hz: number;
  threshold_db: number;
  duration_sec?: number;
}
