/**
 * GoPro SD card watcher — detects card insertion, spawns dump pipeline,
 * publishes progress to MQTT.
 */

import { readdir, access, stat } from "fs/promises";
import { spawn, type ChildProcess } from "child_process";
import { createInterface } from "readline";
import { join } from "path";
import type { MqttClient } from "mqtt";

const SEARCH_DIRS = ["/media", "/mnt", "/run/media"];
const PREFIX = "lemons/";

export interface WatcherOptions {
  pollIntervalMs?: number;
  dest?: string;
  prefix?: string;
}

export type WatcherState = "idle" | "running" | "error";

let pollTimer: ReturnType<typeof setInterval> | null = null;
let state: WatcherState = "idle";
let childProc: ChildProcess | null = null;

/** Exported for testing. */
export function _getState(): WatcherState {
  return state;
}

export async function isGoProCard(path: string): Promise<boolean> {
  try {
    await access(join(path, "DCIM"));
  } catch {
    return false;
  }
  try {
    await access(join(path, "MISC"));
    return true;
  } catch {
    // Fall through to next heuristic
  }
  try {
    await access(join(path, "Get_started_with_GoPro.url"));
    return true;
  } catch {
    return false;
  }
}

export async function detectGoProCard(): Promise<string | null> {
  const found: string[] = [];
  for (const dir of SEARCH_DIRS) {
    let entries: string[];
    try {
      entries = await readdir(dir) as unknown as string[];
    } catch {
      continue;
    }
    for (const entry of entries) {
      const fullPath = join(dir, entry);
      if (await isGoProCard(fullPath)) {
        found.push(fullPath);
        continue;
      }
      // Scan one level deeper for udisks2 mounts (/run/media/<user>/<label>)
      let subEntries: string[];
      try {
        subEntries = await readdir(fullPath) as unknown as string[];
      } catch {
        continue;
      }
      for (const sub of subEntries) {
        const subPath = join(fullPath, sub);
        if (await isGoProCard(subPath)) {
          found.push(subPath);
        }
      }
    }
  }
  // Deduplicate: same device mounted at multiple paths (e.g. /media and /run/media)
  const uniqueByDevice = new Map<string, string>();
  for (const path of found) {
    try {
      const s = await stat(path);
      const key = `${s.dev}`;
      if (!uniqueByDevice.has(key)) {
        uniqueByDevice.set(key, path);
      }
    } catch {
      uniqueByDevice.set(path, path);
    }
  }
  const deduplicated = [...uniqueByDevice.values()];

  if (deduplicated.length === 1) return deduplicated[0];
  if (deduplicated.length > 1) {
    console.warn("[gopro-watcher] Multiple GoPro cards found:", deduplicated);
  }
  return null;
}

function publishMqtt(
  client: MqttClient,
  topic: string,
  payload: string,
  retain = false,
): void {
  client.publish(`${PREFIX}${topic}`, payload, { retain });
}

function runPipeline(
  client: MqttClient,
  mount: string,
  dest: string,
): void {
  state = "running";
  publishMqtt(client, "gopro/dump/status", "transferring", true);

  const child = spawn("vtms-gopro-dump", [
    "--source", mount, "--dest", dest, "--json-progress",
  ], { stdio: ["ignore", "pipe", "pipe"] });
  childProc = child;

  const rl = createInterface({ input: child.stdout! });
  let stderrBuf = "";

  rl.on("line", (line) => {
    try {
      const event = JSON.parse(line);
      if (event.event === "stage") {
        const statusMap: Record<string, string> = {
          transfer: "transferring",
          preprocess: "preprocessing",
          cleanup: "cleaning",
        };
        publishMqtt(
          client,
          "gopro/dump/status",
          statusMap[event.stage] ?? event.stage,
          true,
        );
      }
      publishMqtt(client, "gopro/dump/progress", line);
      if (event.event === "stage_done" || event.event === "done") {
        publishMqtt(client, "gopro/dump/result", line, true);
      }
    } catch {
      // Non-JSON from ffmpeg — ignore
    }
  });

  child.stderr!.on("data", (chunk: Buffer) => {
    stderrBuf += chunk.toString();
  });

  child.on("close", (code) => {
    childProc = null;
    if (code === 0) {
      publishMqtt(client, "gopro/dump/status", "done", true);
      publishMqtt(
        client,
        "alert/tx",
        JSON.stringify({
          text: "GoPro dump complete",
          alert_type: "gopro_dump",
        }),
      );
      // Keep state "running" during cooldown to prevent immediate
      // re-trigger, then reset to "idle" after 30s.
      setTimeout(() => {
        if (state === "running") {
          state = "idle";
          publishMqtt(client, "gopro/dump/status", "idle", true);
        }
      }, 30_000);
    } else {
      state = "error";
      const errMsg =
        stderrBuf.trim().slice(0, 200) || `Exit code ${code}`;
      publishMqtt(client, "gopro/dump/status", "error", true);
      publishMqtt(
        client,
        "gopro/dump/result",
        JSON.stringify({
          event: "error",
          stage: "pipeline",
          message: errMsg,
        }),
        true,
      );
      publishMqtt(
        client,
        "alert/tx",
        JSON.stringify({
          text: `GoPro dump failed: ${errMsg.slice(0, 80)}`,
          alert_type: "gopro_dump",
        }),
      );
      setTimeout(() => {
        if (state === "error") {
          state = "idle";
          publishMqtt(client, "gopro/dump/status", "idle", true);
        }
      }, 60_000);
    }
  });
}

export function startGoProWatcher(
  mqttClient: MqttClient,
  options: WatcherOptions = {},
): void {
  const intervalMs = options.pollIntervalMs ?? 5000;
  const dest = options.dest ?? "/mnt/footage";
  state = "idle";
  publishMqtt(mqttClient, "gopro/dump/status", "idle", true);

  pollTimer = setInterval(async () => {
    if (state !== "idle") return;
    const mount = await detectGoProCard();
    if (mount) {
      console.log("[gopro-watcher] GoPro card detected at", mount);
      runPipeline(mqttClient, mount, dest);
    }
  }, intervalMs);

  console.log(
    `[gopro-watcher] Polling every ${intervalMs / 1000}s, dest: ${dest}`,
  );
}

export function stopGoProWatcher(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (childProc) {
    childProc.kill("SIGTERM");
    setTimeout(() => {
      if (childProc) childProc.kill("SIGKILL");
    }, 5000);
  }
  state = "idle";
}
