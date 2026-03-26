import { useState, useCallback } from "react";
import type { DeviceFirmware } from "../types/firmware";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Convert snake_case device type to Title Case label */
function formatDeviceType(dt: string): string {
  return dt
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

/** Relative time string from ms epoch */
function relativeTime(ms: number | null): string {
  if (ms === null) return "—";
  const delta = Date.now() - ms;
  if (delta < 0) return "just now";
  const sec = Math.floor(delta / 1000);
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  // > 1 hour — show absolute time
  return new Date(ms).toLocaleTimeString("en-US", { hour12: false });
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ManifestEntry {
  device_type: string;
  hash: string;
  files: string[];
}

interface FirmwarePanelProps {
  devices: DeviceFirmware[];
  serverUrl: string;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function FirmwarePanel({ devices, serverUrl }: FirmwarePanelProps) {
  const [manifests, setManifests] = useState<ManifestEntry[]>([]);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [triggeringDevice, setTriggeringDevice] = useState<string | null>(null);
  const [triggerError, setTriggerError] = useState<string | null>(null);
  const [triggerSuccess, setTriggerSuccess] = useState<string | null>(null);

  // Fetch available manifests from OTA proxy
  const checkForUpdates = useCallback(async () => {
    setChecking(true);
    setCheckError(null);
    try {
      const res = await fetch(`${serverUrl}/api/ota/manifests`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { manifests: ManifestEntry[] };
      setManifests(data.manifests ?? []);
    } catch (err) {
      setCheckError(err instanceof Error ? err.message : String(err));
    } finally {
      setChecking(false);
    }
  }, [serverUrl]);

  // Trigger OTA for a specific device
  const triggerOta = useCallback(
    async (deviceType: string, hash: string) => {
      setTriggeringDevice(deviceType);
      setTriggerError(null);
      setTriggerSuccess(null);
      try {
        const res = await fetch(
          `${serverUrl}/api/ota/trigger/${deviceType}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ hash }),
          },
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        setTriggerSuccess(deviceType);
      } catch (err) {
        setTriggerError(
          `${deviceType}: ${err instanceof Error ? err.message : String(err)}`,
        );
      } finally {
        setTriggeringDevice(null);
      }
    },
    [serverUrl],
  );

  // Build a lookup of server-side hashes by device type
  const serverHashMap = new Map(
    manifests.map((m) => [m.device_type, m.hash]),
  );

  return (
    <div className="firmware-panel">
      {/* Header */}
      <div className="firmware-panel__header">
        <span className="firmware-panel__title">
          Firmware
          {devices.length > 0 && (
            <span className="firmware-panel__badge">{devices.length}</span>
          )}
        </span>
        <button
          className="firmware-panel__check-btn"
          onClick={checkForUpdates}
          disabled={checking}
        >
          {checking ? "Checking…" : "Check for Updates"}
        </button>
      </div>

      {/* Errors / success */}
      {checkError && (
        <div className="firmware-panel__error">Fetch failed: {checkError}</div>
      )}
      {triggerError && (
        <div className="firmware-panel__error">OTA failed: {triggerError}</div>
      )}
      {triggerSuccess && (
        <div className="firmware-panel__success">
          OTA triggered for {formatDeviceType(triggerSuccess)}
        </div>
      )}

      {/* Body */}
      {devices.length === 0 ? (
        <div className="firmware-panel__empty">
          No firmware devices detected
        </div>
      ) : (
        <ul className="firmware-panel__list">
          {devices.map((dev) => {
            const serverHash = serverHashMap.get(dev.deviceType);
            const updateAvailable =
              serverHash !== undefined &&
              dev.hash !== null &&
              serverHash !== dev.hash;
            const isTriggering = triggeringDevice === dev.deviceType;

            return (
              <li key={dev.deviceType} className="firmware-device">
                <span className="firmware-device__name">
                  {formatDeviceType(dev.deviceType)}
                </span>
                <code className="firmware-device__hash">
                  {dev.hash && dev.hash !== "unknown"
                    ? dev.hash.slice(0, 8)
                    : "No version info"}
                </code>
                <span className="firmware-device__seen">
                  {relativeTime(dev.lastSeen)}
                </span>
                {updateAvailable && serverHash ? (
                  <button
                    className="firmware-device__update-btn"
                    disabled={isTriggering}
                    onClick={() => triggerOta(dev.deviceType, serverHash)}
                  >
                    {isTriggering ? "Sending…" : "Update"}
                  </button>
                ) : (
                  <span className="firmware-device__status">
                    {serverHash === undefined ? "" : "Up to date"}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
