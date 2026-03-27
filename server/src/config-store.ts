import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const CONFIG_DIR = join(__dirname, "..", "data");
const CONFIG_PATH = join(CONFIG_DIR, "config.json");

export interface GaugeZone {
  from: number;
  to: number;
  color: string;
}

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

export interface GpsCoord {
  lat: number;
  lng: number;
}

export interface FinishLine {
  p1: GpsCoord;
  p2: GpsCoord;
}

export interface CalibrationEntry {
  topic: string;       // e.g. "lemons/analog/fuel_level"
  offset: number;      // added after scaling: calibrated = (raw * scale) + offset
  scale: number;       // multiplied first
  clampMin?: number;   // optional lower bound
  clampMax?: number;   // optional upper bound
}

export interface AppConfig {
  mqtt: { url: string; topicPrefix: string };
  camera: { whepUrl: string; mjpegUrl: string; mode: "webrtc" | "mjpeg" };
  sdr: { audioWsUrl: string };
  server: { url: string };
  ota?: { serverUrl: string; mqttUrl?: string };
  gauges: GaugeConfigEntry[];
  calibration?: CalibrationEntry[];
  finishLine?: FinishLine | null;
}

const DEFAULT_CONFIG: AppConfig = {
  mqtt: {
    url: "ws://192.168.50.24:9090",
    topicPrefix: "lemons/",
  },
  camera: {
    whepUrl: process.env.CAMERA_WHEP_URL ?? "http://localhost:1984/api/webrtc?src=cam",
    mjpegUrl: process.env.CAMERA_MJPEG_URL ?? "http://localhost:1984/api/stream.mjpeg?src=cam",
    mode: (process.env.CAMERA_MODE as "webrtc" | "mjpeg") ?? "webrtc",
  },
  sdr: {
    audioWsUrl: "ws://localhost:9003",
  },
  server: {
    url: "http://localhost:3001",
  },
  ota: {
    serverUrl: "http://localhost:8266",
    mqttUrl: "mqtt://localhost:1883",
  },
  gauges: [
    {
      id: "rpm", topic: "lemons/RPM", label: "RPM",
      min: 0, max: 8000, unit: "rpm",
      zones: [
        { from: 0, to: 5000, color: "#4ade80" },
        { from: 5000, to: 6500, color: "#facc15" },
        { from: 6500, to: 8000, color: "#ef4444" },
      ],
    },
    {
      id: "speed", topic: "lemons/SPEED", label: "Speed",
      min: 0, max: 200, unit: "km/h",
      zones: [{ from: 0, to: 200, color: "#4ade80" }],
    },
    {
      id: "coolant", topic: "lemons/COOLANT_TEMP", label: "Coolant",
      min: 0, max: 130, unit: "\u00b0C",
      zones: [
        { from: 0, to: 50, color: "#60a5fa" },
        { from: 50, to: 100, color: "#4ade80" },
        { from: 100, to: 115, color: "#facc15" },
        { from: 115, to: 130, color: "#ef4444" },
      ],
    },
    {
      id: "oil_temp", topic: "lemons/OIL_TEMP", label: "Oil Temp",
      min: 0, max: 150, unit: "\u00b0C",
      zones: [
        { from: 0, to: 60, color: "#60a5fa" },
        { from: 60, to: 120, color: "#4ade80" },
        { from: 120, to: 135, color: "#facc15" },
        { from: 135, to: 150, color: "#ef4444" },
      ],
    },
    {
      id: "throttle", topic: "lemons/THROTTLE_POS", label: "Throttle",
      min: 0, max: 100, unit: "%",
      zones: [{ from: 0, to: 100, color: "#4ade80" }],
    },
    {
      id: "load", topic: "lemons/ENGINE_LOAD", label: "Load",
      min: 0, max: 100, unit: "%",
      zones: [
        { from: 0, to: 70, color: "#4ade80" },
        { from: 70, to: 90, color: "#facc15" },
        { from: 90, to: 100, color: "#ef4444" },
      ],
    },
  ],
  calibration: [],
  finishLine: null,
};

export async function loadConfig(): Promise<AppConfig> {
  try {
    const raw = await readFile(CONFIG_PATH, "utf-8");
    const parsed = JSON.parse(raw);
    validateConfig(parsed);
    const defaults = structuredClone(DEFAULT_CONFIG);
    // Deep merge: per-section spread preserves nested objects
    return {
      mqtt: { ...defaults.mqtt, ...parsed.mqtt },
      camera: { ...defaults.camera, ...(parsed.camera ?? {}) },
      sdr: { ...defaults.sdr, ...(parsed.sdr ?? {}) },
      server: { ...defaults.server, ...(parsed.server ?? {}) },
      ota: { ...defaults.ota!, ...(parsed.ota ?? {}) },
      gauges: parsed.gauges, // gauges is an array, take as-is from saved config
      calibration: parsed.calibration ?? defaults.calibration,
      finishLine: parsed.finishLine ?? defaults.finishLine,
    };
  } catch {
    console.warn("Failed to load config, using defaults");
    return structuredClone(DEFAULT_CONFIG);
  }
}

export async function saveConfig(config: AppConfig): Promise<void> {
  validateConfig(config);
  await mkdir(CONFIG_DIR, { recursive: true });
  const tmpPath = CONFIG_PATH + ".tmp";
  await writeFile(tmpPath, JSON.stringify(config, null, 2), "utf-8");
  await rename(tmpPath, CONFIG_PATH);
}

export function getDefaultConfig(): AppConfig {
  return structuredClone(DEFAULT_CONFIG);
}

function validateConfig(config: unknown): asserts config is AppConfig {
  if (typeof config !== "object" || config === null) {
    throw new Error("Config must be an object");
  }
  const c = config as Record<string, unknown>;
  if (!c.mqtt || typeof c.mqtt !== "object") throw new Error("Missing mqtt config");
  if (!Array.isArray(c.gauges)) throw new Error("gauges must be an array");

  // SDR config is optional for backward compatibility with saved configs
  if (c.sdr !== undefined) {
    if (typeof c.sdr !== "object" || c.sdr === null) throw new Error("sdr must be an object");
    const sdr = c.sdr as Record<string, unknown>;
    if (typeof sdr.audioWsUrl !== "string") throw new Error("sdr.audioWsUrl must be a string");
  }

  // Server config is optional for backward compatibility
  if (c.server !== undefined) {
    if (typeof c.server !== "object" || c.server === null) throw new Error("server must be an object");
    const server = c.server as Record<string, unknown>;
    if (typeof server.url !== "string") throw new Error("server.url must be a string");
  }

  // Camera config is optional for backward compatibility
  if (c.camera !== undefined) {
    if (typeof c.camera !== "object" || c.camera === null) throw new Error("camera must be an object");
    const camera = c.camera as Record<string, unknown>;
    if (typeof camera.whepUrl !== "string") throw new Error("camera.whepUrl must be a string");
    if (camera.mjpegUrl !== undefined && typeof camera.mjpegUrl !== "string") throw new Error("camera.mjpegUrl must be a string");
    if (camera.mode !== undefined && camera.mode !== "webrtc" && camera.mode !== "mjpeg") throw new Error("camera.mode must be 'webrtc' or 'mjpeg'");
  }

  // OTA config is optional for backward compatibility
  if (c.ota !== undefined) {
    if (typeof c.ota !== "object" || c.ota === null) throw new Error("ota must be an object");
    const ota = c.ota as Record<string, unknown>;
    if (typeof ota.serverUrl !== "string") throw new Error("ota.serverUrl must be a string");
    if (ota.mqttUrl !== undefined && typeof ota.mqttUrl !== "string") throw new Error("ota.mqttUrl must be a string");
  }

  // finishLine is optional
  if (c.finishLine !== undefined && c.finishLine !== null) {
    if (typeof c.finishLine !== "object") throw new Error("finishLine must be an object or null");
    const fl = c.finishLine as Record<string, unknown>;
    for (const key of ["p1", "p2"] as const) {
      if (!fl[key] || typeof fl[key] !== "object") throw new Error(`finishLine.${key} must be an object`);
      const pt = fl[key] as Record<string, unknown>;
      if (typeof pt.lat !== "number") throw new Error(`finishLine.${key}.lat must be a number`);
      if (typeof pt.lng !== "number") throw new Error(`finishLine.${key}.lng must be a number`);
    }
  }

  // Calibration is optional
  if (c.calibration !== undefined) {
    if (!Array.isArray(c.calibration)) throw new Error("calibration must be an array");
    for (const entry of c.calibration as unknown[]) {
      if (typeof entry !== "object" || entry === null) throw new Error("Each calibration entry must be an object");
      const cal = entry as Record<string, unknown>;
      if (typeof cal.topic !== "string") throw new Error("calibration.topic must be a string");
      if (typeof cal.offset !== "number") throw new Error("calibration.offset must be a number");
      if (typeof cal.scale !== "number") throw new Error("calibration.scale must be a number");
      if (cal.clampMin !== undefined && typeof cal.clampMin !== "number") {
        throw new Error("calibration.clampMin must be a number");
      }
      if (cal.clampMax !== undefined && typeof cal.clampMax !== "number") {
        throw new Error("calibration.clampMax must be a number");
      }
      if (
        typeof cal.clampMin === "number" &&
        typeof cal.clampMax === "number" &&
        cal.clampMin >= cal.clampMax
      ) {
        throw new Error(`calibration "${cal.topic}": clampMin must be less than clampMax`);
      }
    }
  }

  const mqtt = c.mqtt as Record<string, unknown>;
  if (typeof mqtt.url !== "string") throw new Error("mqtt.url must be a string");
  if (typeof mqtt.topicPrefix !== "string") throw new Error("mqtt.topicPrefix must be a string");

  for (const g of c.gauges as unknown[]) {
    if (typeof g !== "object" || g === null) throw new Error("Each gauge must be an object");
    const gauge = g as Record<string, unknown>;
    if (typeof gauge.id !== "string") throw new Error("gauge.id must be a string");
    if (typeof gauge.topic !== "string") throw new Error("gauge.topic must be a string");
    if (typeof gauge.label !== "string") throw new Error("gauge.label must be a string");
    if (typeof gauge.min !== "number") throw new Error("gauge.min must be a number");
    if (typeof gauge.max !== "number") throw new Error("gauge.max must be a number");
    if (gauge.min >= gauge.max) throw new Error(`gauge "${gauge.id}": min must be less than max`);
    if (typeof gauge.unit !== "string") throw new Error("gauge.unit must be a string");
    if (gauge.zones !== undefined) {
      if (!Array.isArray(gauge.zones)) throw new Error("gauge.zones must be an array");
      for (const z of gauge.zones) {
        if (typeof z !== "object" || z === null) throw new Error("zone must be an object");
        if (typeof z.from !== "number") throw new Error("zone.from must be a number");
        if (typeof z.to !== "number") throw new Error("zone.to must be a number");
        if (typeof z.color !== "string") throw new Error("zone.color must be a string");
      }
    }
    if (gauge.decimals !== undefined && typeof gauge.decimals !== "number") {
      throw new Error("gauge.decimals must be a number");
    }
  }
}
