import { existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import express from "express";
import mqtt from "mqtt";
import { WebSocketServer, WebSocket } from "ws";
import { loadConfig, saveConfig, getDefaultConfig } from "./config-store.js";
import { telemetryRouter } from "./telemetry-api.js";
import { runMigrations } from "./migrate.js";
import { driverRouter } from "./driver-api.js";
import { sessionRouter } from "./session-api.js";
import { createSamplesRouter } from "./samples-api.js";
import { reportRouter } from "./report-api.js";
import { createSectorRouter } from "./sector-api.js";
import { createStrategyRouter } from "./strategy-api.js";
import { eventRouter } from "./event-api.js";
import { checklistTemplateRouter } from "./checklist-api.js";
import { createChecklistRunRouter } from "./checklist-run-api.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

const app = express();
const PORT = parseInt(process.env.PORT ?? "3001", 10);
const HOST = process.env.HOST ?? "0.0.0.0";

// ── Services ──────────────────────────────────────────

// ── CORS (permissive — internal tool accessed from various hostnames) ───

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin) {
    res.header("Access-Control-Allow-Origin", origin);
    res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    res.header("Access-Control-Allow-Headers", "Content-Type");
  }
  if (req.method === "OPTIONS") {
    res.sendStatus(204);
    return;
  }
  next();
});

app.use(express.json({ limit: "100kb" }));

// ── Routes ────────────────────────────────────────────

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

// GoPro status — latest state from MQTT (published by gopro-ble on car-pi)
let latestGoProStatus: Record<string, unknown> = { connected: false };

// TODO: Subscribe to MQTT topic lemons/gopro/status to populate latestGoProStatus

app.get("/api/gopro/status", (_req, res) => {
  res.json(latestGoProStatus);
});

app.post("/api/gopro/command", (req, res) => {
  const { command, value } = req.body as { command?: string; value?: string };
  if (!command) {
    res.status(400).json({ error: "Missing 'command' field" });
    return;
  }
  // TODO: Publish to MQTT topic lemons/gopro/cmd/<command>
  res.json({ status: "sent", command, value });
});

// Config API
app.get("/api/config", async (req, res) => {
  try {
    const config = await loadConfig();
    // Resolve localhost URLs to match the hostname the browser used to reach us
    const resolved = resolveConfigUrls(config, req);
    res.json(resolved);
  } catch (err) {
    res.status(500).json({ error: "Failed to load config", detail: String(err) });
  }
});

app.put("/api/config", async (req, res) => {
  try {
    await saveConfig(req.body);
    const config = await loadConfig();
    res.json(config);
  } catch (err) {
    res.status(400).json({ error: "Invalid config", detail: String(err) });
  }
});

app.get("/api/config/defaults", (_req, res) => {
  res.json(getDefaultConfig());
});

app.use("/api/telemetry", telemetryRouter);
app.use("/api/drivers", driverRouter);
app.use("/api/sessions", sessionRouter);
app.use("/api/sessions/:id/samples", createSamplesRouter());
app.use("/api/sessions/:id/sectors", createSectorRouter());
app.use("/api/sessions/:id", createStrategyRouter());
app.use("/api/sessions", reportRouter);
app.use("/api/events", eventRouter);
app.use("/api/events/:eventId/checklist-runs", createChecklistRunRouter());
app.use("/api/checklist-templates", checklistTemplateRouter);

app.post("/api/migrate", async (_req, res) => {
  try {
    await runMigrations();
    res.json({ status: "ok" });
  } catch (err) {
    res.status(500).json({ error: "Migration failed", detail: String(err) });
  }
});

// ── OTA proxy routes ─────────────────────────────────

const OTA_DEVICE_TYPES = [
  "analog_sensors",
  "temp_sensor",
  "thermoprobe",
  "led_controller",
] as const;

interface OtaManifestEntry {
  device_type: string;
  hash: string;
  files: string[];
}

app.get("/api/ota/manifests", async (_req, res) => {
  try {
    const config = await loadConfig();
    const baseUrl = config.ota?.serverUrl ?? "http://localhost:8266";
    const manifests: OtaManifestEntry[] = [];

    const results = await Promise.allSettled(
      OTA_DEVICE_TYPES.map(async (dt) => {
        const resp = await fetch(`${baseUrl}/manifest/${dt}`);
        if (!resp.ok) return null;
        return (await resp.json()) as OtaManifestEntry;
      }),
    );

    for (const r of results) {
      if (r.status === "fulfilled" && r.value !== null) {
        manifests.push(r.value);
      }
    }

    res.json({ manifests });
  } catch (err) {
    res.status(502).json({ error: "Failed to fetch OTA manifests", detail: String(err) });
  }
});

app.post("/api/ota/trigger/:deviceType", async (req, res) => {
  const { deviceType } = req.params;
  const { hash } = req.body as { hash?: string };

  if (!hash || typeof hash !== "string") {
    res.status(400).json({ error: "Missing or invalid 'hash' in request body" });
    return;
  }

  try {
    const config = await loadConfig();
    const mqttUrl = config.ota?.mqttUrl ?? "mqtt://localhost:1883";
    const topic = `vtms/ota/${deviceType}/notify`;
    const payload = JSON.stringify({ hash });

    const client = await mqtt.connectAsync(mqttUrl, { connectTimeout: 5000 });
    try {
      await client.publishAsync(topic, payload, { retain: true });
    } finally {
      await client.endAsync();
    }

    res.json({ status: "triggered", topic, hash });
  } catch (err) {
    res.status(502).json({ error: "Failed to trigger OTA update", detail: String(err) });
  }
});

// ── Config URL resolver ──────────────────────────────
// When the dashboard is accessed via a non-localhost hostname (e.g. Tailscale),
// config URLs that reference "localhost" won't work from the browser.  Rewrite
// them to use the hostname from the incoming request's Host header.

import type { Request } from "express";
import type { AppConfig } from "./config-store.js";

function resolveConfigUrls(config: AppConfig, req: Request): AppConfig {
  const requestHost = req.headers.host ?? `localhost:${PORT}`;
  const hostname = requestHost.split(":")[0];

  // If the browser is already on localhost, nothing to resolve
  if (hostname === "localhost" || hostname === "127.0.0.1") {
    return config;
  }

  function rewriteLocalhost(url: string): string {
    try {
      const parsed = new URL(url);
      if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") {
        parsed.hostname = hostname;
      }
      return parsed.toString().replace(/\/$/, ""); // trim trailing slash
    } catch {
      return url;
    }
  }

  // Clone to avoid mutating the saved/default config
  const resolved = structuredClone(config);
  resolved.camera.whepUrl = rewriteLocalhost(resolved.camera.whepUrl);
  resolved.camera.mjpegUrl = rewriteLocalhost(resolved.camera.mjpegUrl);
  resolved.sdr.audioWsUrl = rewriteLocalhost(resolved.sdr.audioWsUrl);
  resolved.server.url = rewriteLocalhost(resolved.server.url);

  if (resolved.ota) {
    resolved.ota.serverUrl = rewriteLocalhost(resolved.ota.serverUrl);
  }

  return resolved;
}

// ── Static frontend (production) ─────────────────────
// In Docker, web/dist is copied to ../public relative to server dist.
// Serve it if the directory exists; skip in dev (Vite handles it).

const publicDir = join(__dirname, "..", "public");
if (existsSync(publicDir)) {
  app.use(express.static(publicDir));
  // SPA catch-all: serve index.html for any non-API route
  app.get("/{*splat}", (_req, res) => {
    res.sendFile(join(publicDir, "index.html"));
  });
}

// ── Start server ──────────────────────────────────────

(async () => {
  try {
    await runMigrations();
  } catch (err) {
    console.error("[startup] *** DATABASE MIGRATION FAILED ***");
    console.error("[startup] All database-backed endpoints will return 500 errors.");
    console.error("[startup] Ensure POSTGRES_HOST, POSTGRES_USER, POSTGRES_PASSWORD, and POSTGRES_DATABASE are set.");
    console.error("[startup] Error:", err);
  }

  const server = app.listen(PORT, HOST, () => {
    console.log(`VTMS server listening on http://${HOST}:${PORT}`);
  });

// ── MQTT WebSocket proxy ─────────────────────────────
// Proxies browser MQTT-over-WebSocket connections to the real MQTT broker,
// so browsers outside the broker's LAN can connect via the server.

const mqttProxyWss = new WebSocketServer({ noServer: true });

server.on("upgrade", (req, socket, head) => {
  if (req.url === "/mqtt") {
    mqttProxyWss.handleUpgrade(req, socket, head, (ws) => {
      mqttProxyWss.emit("connection", ws);
    });
  }
  // Other WebSocket upgrades (stream, etc.) are handled by their own servers
});

mqttProxyWss.on("connection", async (clientWs) => {
  let brokerUrl: string;
  try {
    const config = await loadConfig();
    brokerUrl = config.mqtt.url;
  } catch {
    brokerUrl = "ws://192.168.50.24:9090";
  }

  console.log(`[mqtt-proxy] Client connected, proxying to ${brokerUrl}`);

  const brokerWs = new WebSocket(brokerUrl, ["mqtt"], {
    // Forward the MQTT sub-protocol
  });

  brokerWs.on("open", () => {
    console.log("[mqtt-proxy] Connected to MQTT broker");
  });

  // Pipe data bidirectionally (binary MQTT frames)
  clientWs.on("message", (data, isBinary) => {
    if (brokerWs.readyState === WebSocket.OPEN) {
      brokerWs.send(data, { binary: isBinary });
    }
  });

  brokerWs.on("message", (data, isBinary) => {
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(data, { binary: isBinary });
    }
  });

  // Close propagation
  clientWs.on("close", () => {
    console.log("[mqtt-proxy] Client disconnected");
    if (brokerWs.readyState === WebSocket.OPEN || brokerWs.readyState === WebSocket.CONNECTING) {
      brokerWs.close();
    }
  });

  brokerWs.on("close", () => {
    if (clientWs.readyState === WebSocket.OPEN || clientWs.readyState === WebSocket.CONNECTING) {
      clientWs.close();
    }
  });

  brokerWs.on("error", (err) => {
    console.error("[mqtt-proxy] Broker connection error:", err.message);
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.close();
    }
  });

  clientWs.on("error", (err) => {
    console.error("[mqtt-proxy] Client connection error:", err.message);
    if (brokerWs.readyState === WebSocket.OPEN) {
      brokerWs.close();
    }
  });
});

// ── Graceful shutdown ─────────────────────────────────

process.on("SIGTERM", () => {
  console.log("SIGTERM received, shutting down...");
  process.exit(0);
});

process.on("SIGINT", () => {
  console.log("SIGINT received, shutting down...");
  process.exit(0);
});

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled rejection:", reason);
});

process.on("uncaughtException", (err) => {
  console.error("Uncaught exception:", err);
  process.exit(1);
});

})();
