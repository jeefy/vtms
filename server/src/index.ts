import { existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import type { Server } from "http";

import express, { type Request } from "express";
import helmet from "helmet";
import compression from "compression";
import morgan from "morgan";
import rateLimit from "express-rate-limit";
import mqtt from "mqtt";
import { WebSocketServer, WebSocket } from "ws";

import { loadConfig, saveConfig, getDefaultConfig, type AppConfig } from "./config-store.js";
import { runMigrations } from "./migrate.js";
import { shutdownPool } from "./db.js";
import { requireApiKey } from "./auth.js";
import { startGoProWatcher, stopGoProWatcher } from "./gopro-watcher.js";

import { telemetryRouter } from "./telemetry-api.js";
import { driverRouter } from "./driver-api.js";
import { sessionRouter } from "./session-api.js";
import { createSamplesRouter } from "./samples-api.js";
import { reportRouter } from "./report-api.js";
import { createSectorRouter } from "./sector-api.js";
import { createStrategyRouter } from "./strategy-api.js";
import { eventRouter } from "./event-api.js";
import { checklistTemplateRouter } from "./checklist-api.js";
import { createChecklistRunRouter } from "./checklist-run-api.js";
import { recordingsRouter } from "./recordings-api.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

const app = express();
const PORT = parseInt(process.env.PORT ?? "3001", 10);
const HOST = process.env.HOST ?? "0.0.0.0";

// ── Security headers ─────────────────────────────────
app.use(
  helmet({
    // CSP is handled by the SPA's own meta tags; relax here to avoid
    // blocking inline scripts from Vite / the React dev server.
    contentSecurityPolicy: false,
  }),
);

// ── CORS ─────────────────────────────────────────────
// Use an explicit allowlist when VTMS_CORS_ORIGINS is set (comma-separated).
// Falls back to reflecting the request origin for ease of local / Tailscale use.
const CORS_ALLOWLIST = process.env.VTMS_CORS_ORIGINS
  ? process.env.VTMS_CORS_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean)
  : null;

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin) {
    const allowed =
      CORS_ALLOWLIST === null || CORS_ALLOWLIST.includes(origin);
    if (allowed) {
      res.header("Access-Control-Allow-Origin", origin);
      res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
      res.header("Access-Control-Allow-Headers", "Content-Type, Authorization");
      res.header("Access-Control-Max-Age", "86400");
    }
  }
  if (req.method === "OPTIONS") {
    res.sendStatus(204);
    return;
  }
  next();
});

// ── Request logging ──────────────────────────────────
app.use(morgan("short"));

// ── Compression ──────────────────────────────────────
app.use(compression());

// ── Rate limiting ────────────────────────────────────
const apiLimiter = rateLimit({
  windowMs: 60_000,
  max: parseInt(process.env.VTMS_RATE_LIMIT ?? "300", 10),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests, please try again later" },
});
app.use("/api/", apiLimiter);

// ── Body parsing ─────────────────────────────────────
app.use(express.json({ limit: "100kb" }));

// ── Authentication ───────────────────────────────────
// Health check is intentionally BEFORE auth so load-balancers can probe.
app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", uptime: process.uptime() });
});
app.use("/api/", requireApiKey);

// ── Routes ───────────────────────────────────────────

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
    const resolved = resolveConfigUrls(config, req);
    res.json(resolved);
  } catch (err) {
    console.error("[index] Failed to load config:", err);
    res.status(500).json({ error: "Failed to load config" });
  }
});

app.put("/api/config", async (req, res) => {
  try {
    await saveConfig(req.body);
    const config = await loadConfig();
    res.json(config);
  } catch (err) {
    console.error("[index] Failed to save config:", err);
    res.status(400).json({ error: "Invalid config" });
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
app.use("/api/recordings", recordingsRouter);

app.post("/api/migrate", async (_req, res) => {
  try {
    await runMigrations();
    res.json({ status: "ok" });
  } catch (err) {
    console.error("[index] Migration failed:", err);
    res.status(500).json({ error: "Migration failed" });
  }
});

// ── OTA proxy routes ─────────────────────────────────

const OTA_DEVICE_TYPES = new Set([
  "analog_sensors",
  "temp_sensor",
  "thermoprobe",
  "led_controller",
]);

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
      [...OTA_DEVICE_TYPES].map(async (dt) => {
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
    console.error("[index] Failed to fetch OTA manifests:", err);
    res.status(502).json({ error: "Failed to fetch OTA manifests" });
  }
});

app.post("/api/ota/trigger/:deviceType", async (req, res) => {
  const { deviceType } = req.params;

  // Validate device type against the known allowlist
  if (!OTA_DEVICE_TYPES.has(deviceType)) {
    res.status(400).json({ error: `Unknown device type: ${deviceType}` });
    return;
  }

  const { hash } = req.body as { hash?: string };
  if (!hash || typeof hash !== "string" || !/^[a-fA-F0-9]{8,64}$/.test(hash)) {
    res.status(400).json({ error: "Missing or invalid 'hash' (expected hex string)" });
    return;
  }

  try {
    const config = await loadConfig();
    const mqttUrl =
      process.env.MQTT_BROKER_URL ?? config.ota?.mqttUrl ?? "mqtt://localhost:1883";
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
    console.error("[index] Failed to trigger OTA update:", err);
    res.status(502).json({ error: "Failed to trigger OTA update" });
  }
});

// ── Config URL resolver ──────────────────────────────
// When the dashboard is accessed via a non-localhost hostname (e.g. Tailscale),
// config URLs that reference "localhost" won't work from the browser.  Rewrite
// them to use the hostname from the incoming request's Host header.

function resolveConfigUrls(config: AppConfig, req: Request): AppConfig {
  const hostHeader = req.headers.host ?? `localhost:${PORT}`;
  const hostname = hostHeader.split(":")[0];

  if (hostname === "localhost" || hostname === "127.0.0.1") {
    return config;
  }

  function rewriteLocalhost(url: string): string {
    try {
      const parsed = new URL(url);
      if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") {
        parsed.hostname = hostname;
      }
      return parsed.toString().replace(/\/$/, "");
    } catch {
      return url;
    }
  }

  const resolved = structuredClone(config);
  resolved.mqtt.url = rewriteLocalhost(resolved.mqtt.url);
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

const publicDir = join(__dirname, "..", "public");
if (existsSync(publicDir)) {
  app.use(express.static(publicDir));
  app.get("/{*splat}", (_req, res) => {
    res.sendFile(join(publicDir, "index.html"));
  });
}

// ── Start server ─────────────────────────────────────

(async () => {
  try {
    await runMigrations();
  } catch (err) {
    console.error("[startup] *** DATABASE MIGRATION FAILED ***");
    console.error("[startup] All database-backed endpoints will return 500 errors.");
    console.error("[startup] Ensure POSTGRES_HOST, POSTGRES_USER, POSTGRES_PASSWORD, and POSTGRES_DATABASE are set.");
    console.error("[startup] Error:", err);
  }

  const server: Server = app.listen(PORT, HOST, () => {
    console.log(`VTMS server listening on http://${HOST}:${PORT}`);
  });

  // ── MQTT WebSocket proxy ───────────────────────────
  const mqttProxyWss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (req, socket, head) => {
    if (req.url === "/mqtt") {
      mqttProxyWss.handleUpgrade(req, socket, head, (ws) => {
        mqttProxyWss.emit("connection", ws);
      });
    } else {
      // Reject unknown upgrade requests instead of silently ignoring them
      socket.destroy();
    }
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

    const brokerWs = new WebSocket(brokerUrl, ["mqtt"]);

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

  // ── Backend MQTT client (for watcher + subscriptions) ──
  let mqttClient: mqtt.MqttClient | null = null;
  try {
    const config = await loadConfig();
    const mqttUrl =
      process.env.MQTT_BROKER_URL ?? config.ota?.mqttUrl ?? "mqtt://localhost:1883";
    console.log(`[mqtt] Connecting backend client to ${mqttUrl}`);
    mqttClient = mqtt.connect(mqttUrl, {
      clientId: `vtms-server-${process.pid}`,
      reconnectPeriod: 5000,
    });
    mqttClient.on("connect", () => {
      console.log("[mqtt] Backend MQTT client connected");
    });
    mqttClient.on("error", (err) => {
      console.error("[mqtt] Backend MQTT client error:", err.message || err);
    });
  } catch (err) {
    console.error("[mqtt] Failed to create backend MQTT client:", err);
  }

  // ── GoPro SD card watcher ────────────────────────────
  if (process.env.GOPRO_DUMP_ENABLED !== "false" && mqttClient) {
    startGoProWatcher(mqttClient, {
      pollIntervalMs:
        parseInt(process.env.GOPRO_DUMP_POLL_S ?? "5", 10) * 1000,
      dest: process.env.GOPRO_DUMP_DEST ?? "/mnt/footage",
    });
  }

  // ── Graceful shutdown ──────────────────────────────

  async function shutdown(signal: string): Promise<void> {
    console.log(`${signal} received, shutting down gracefully...`);

    // Stop accepting new connections
    server.close(() => {
      console.log("[shutdown] HTTP server closed");
    });

    // Close all WebSocket proxy connections
    for (const ws of mqttProxyWss.clients) {
      ws.close();
    }

    // Stop GoPro watcher
    stopGoProWatcher();

    // Close backend MQTT client
    if (mqttClient) {
      mqttClient.end(true);
    }

    // Drain the database pool
    try {
      await shutdownPool();
      console.log("[shutdown] Database pool drained");
    } catch (err) {
      console.error("[shutdown] Error draining pool:", err);
    }

    process.exit(0);
  }

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));

  process.on("unhandledRejection", (reason) => {
    console.error("Unhandled rejection:", reason);
  });

  process.on("uncaughtException", (err) => {
    console.error("Uncaught exception:", err);
    process.exit(1);
  });
})();
