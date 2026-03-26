#!/usr/bin/env tsx
/**
 * Mock GoPro MQTT publisher for VTMS.
 *
 * Simulates the gopro-ble service by publishing GoPro status messages
 * to MQTT. Useful for local development without a real GoPro or car-pi.
 *
 * Usage:
 *   npx tsx scripts/mock-gopro.ts                         # defaults
 *   npx tsx scripts/mock-gopro.ts --broker mqtt://localhost:1883
 *   npx tsx scripts/mock-gopro.ts --prefix lemons/gopro/
 */
import mqtt from "mqtt";

// ---------- CLI args ----------
const args = process.argv.slice(2);
function getArg(name: string, fallback: string): string {
  const idx = args.indexOf(`--${name}`);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
}

const BROKER_URL = getArg("broker", "mqtt://localhost:1883");
const PREFIX = getArg("prefix", "lemons/gopro/");
const PUBLISH_INTERVAL = 2000;

// ---------- Simulated camera state ----------
interface CameraState {
  connected: boolean;
  recording: boolean;
  preset: "video" | "photo" | "timelapse";
  battery: number;
  storage_gb: number;
  stream_active: boolean;
}

const camera: CameraState = {
  connected: true,
  recording: false,
  preset: "video",
  battery: 85,
  storage_gb: 50,
  stream_active: true,
};

// Battery drains ~1%/min, storage decreases when recording
setInterval(() => {
  camera.battery = Math.max(0, camera.battery - 0.017); // ~1%/min
  if (camera.recording) {
    camera.storage_gb = Math.max(0, camera.storage_gb - 0.005); // ~300MB/min
  }
}, 1000);

// ---------- MQTT connection ----------
const client = mqtt.connect(BROKER_URL, {
  clientId: `mock-gopro-${Math.random().toString(16).slice(2, 8)}`,
  clean: true,
});

client.on("connect", () => {
  console.log(`[mock-gopro] Connected to ${BROKER_URL}`);
  console.log(`[mock-gopro] Publishing to ${PREFIX}status every ${PUBLISH_INTERVAL}ms`);

  // Subscribe to command topics
  client.subscribe(`${PREFIX}cmd/#`, (err) => {
    if (err) console.error("[mock-gopro] Subscribe error:", err.message);
    else console.log(`[mock-gopro] Listening for commands on ${PREFIX}cmd/#`);
  });
});

client.on("message", (topic, payload) => {
  const cmd = topic.replace(`${PREFIX}cmd/`, "");
  const value = payload.toString();
  console.log(`[mock-gopro] Command received: ${cmd} = ${value}`);

  switch (cmd) {
    case "shutter":
      camera.recording = value === "start";
      console.log(`[mock-gopro] Recording ${camera.recording ? "started" : "stopped"}`);
      break;
    case "preset":
      if (value === "video" || value === "photo" || value === "timelapse") {
        camera.preset = value;
        console.log(`[mock-gopro] Preset set to ${value}`);
      }
      break;
    default:
      console.log(`[mock-gopro] Unknown command: ${cmd}`);
  }

  // Publish updated status immediately after command
  publishStatus();
});

function publishStatus() {
  const status = {
    connected: camera.connected,
    battery: Math.round(camera.battery),
    recording: camera.recording,
    preset: camera.preset,
    storage_gb: Math.round(camera.storage_gb * 10) / 10,
    stream_active: camera.stream_active,
  };
  client.publish(`${PREFIX}status`, JSON.stringify(status), { retain: true });
}

// Periodic status publishing
setInterval(() => {
  publishStatus();

  const bat = Math.round(camera.battery);
  const stor = camera.storage_gb.toFixed(1);
  const rec = camera.recording ? "REC" : "IDLE";
  process.stdout.write(
    `\r[mock-gopro] ${rec} | ${camera.preset} | Bat: ${bat}% | Storage: ${stor}GB   `,
  );
}, PUBLISH_INTERVAL);

client.on("error", (err) => {
  console.error("[mock-gopro] MQTT error:", err.message);
});

// Graceful shutdown
const shutdown = () => {
  console.log("\n[mock-gopro] Shutting down...");
  // Publish offline status
  const offlineStatus = { connected: false, battery: null, recording: false, preset: "video", storage_gb: null, stream_active: false };
  client.publish(`${PREFIX}status`, JSON.stringify(offlineStatus), { retain: true }, () => {
    client.end(false, () => process.exit(0));
  });
  // Force exit if clean shutdown takes too long
  setTimeout(() => process.exit(0), 2000);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
