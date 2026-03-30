import { useState, useRef, useCallback } from "react";
import type { AppConfig, CalibrationEntry, CameraConfig, GaugeConfigEntry, MqttConfig, SDRConfig } from "../types/config";
import type { AlertRule, AlertCondition, AlertSeverity, ComparisonOp, ThresholdCondition, RateCondition, SessionRelativeCondition } from "../types/alerts";
import type { Driver } from "../types/session";
import type { Event } from "../types/event";
import { DriverManager } from "./DriverManager";

/**
 * Validate that a parsed JSON value has the shape of an AppConfig.
 * Returns null on success or an error message string.
 */
function validateImportedConfig(value: unknown): string | null {
  if (typeof value !== "object" || value === null) return "Config must be a JSON object";
  const c = value as Record<string, unknown>;

  // mqtt
  if (!c.mqtt || typeof c.mqtt !== "object") return "Missing 'mqtt' section";
  const mqtt = c.mqtt as Record<string, unknown>;
  if (typeof mqtt.url !== "string") return "mqtt.url must be a string";
  if (typeof mqtt.topicPrefix !== "string") return "mqtt.topicPrefix must be a string";

  // camera
  if (c.camera) {
    const cam = c.camera as Record<string, unknown>;
    if (typeof cam.whepUrl !== "string") return "camera.whepUrl must be a string";
    if (cam.mjpegUrl !== undefined && typeof cam.mjpegUrl !== "string") return "camera.mjpegUrl must be a string";
    if (cam.mode !== undefined && cam.mode !== "webrtc" && cam.mode !== "mjpeg") return "camera.mode must be 'webrtc' or 'mjpeg'";
  }

  // sdr (optional for backward compat)
  if (c.sdr !== undefined) {
    if (typeof c.sdr !== "object" || c.sdr === null) return "sdr must be an object";
    const sdr = c.sdr as Record<string, unknown>;
    if (typeof sdr.audioWsUrl !== "string") return "sdr.audioWsUrl must be a string";
  }

  // gauges
  if (!Array.isArray(c.gauges)) return "gauges must be an array";
  for (let i = 0; i < c.gauges.length; i++) {
    const g = c.gauges[i];
    if (typeof g !== "object" || g === null) return `gauges[${i}] must be an object`;
    const gauge = g as Record<string, unknown>;
    if (typeof gauge.id !== "string") return `gauges[${i}].id must be a string`;
    if (typeof gauge.topic !== "string") return `gauges[${i}].topic must be a string`;
    if (typeof gauge.label !== "string") return `gauges[${i}].label must be a string`;
    if (typeof gauge.min !== "number") return `gauges[${i}].min must be a number`;
    if (typeof gauge.max !== "number") return `gauges[${i}].max must be a number`;
    if (gauge.min >= gauge.max) return `gauges[${i}]: min must be less than max`;
    if (typeof gauge.unit !== "string") return `gauges[${i}].unit must be a string`;
    if (gauge.zones !== undefined) {
      if (!Array.isArray(gauge.zones)) return `gauges[${i}].zones must be an array`;
      for (let zi = 0; zi < gauge.zones.length; zi++) {
        const z = gauge.zones[zi];
        if (typeof z !== "object" || z === null) return `gauges[${i}].zones[${zi}] must be an object`;
        if (typeof z.from !== "number") return `gauges[${i}].zones[${zi}].from must be a number`;
        if (typeof z.to !== "number") return `gauges[${i}].zones[${zi}].to must be a number`;
        if (typeof z.color !== "string") return `gauges[${i}].zones[${zi}].color must be a string`;
      }
    }
    if (gauge.decimals !== undefined && typeof gauge.decimals !== "number") {
      return `gauges[${i}].decimals must be a number`;
    }
  }

  return null;
}

interface SettingsPanelProps {
  config: AppConfig;
  onSave: (config: AppConfig) => Promise<{ ok: boolean; error?: string }>;
  onReset: () => Promise<{ ok: boolean; error?: string; config?: AppConfig }>;
  onClose: () => void;
  drivers: Driver[];
  onCreateDriver: (name: string) => Promise<{ ok: boolean; error?: string }>;
  onDeleteDriver: (id: number) => Promise<{ ok: boolean; error?: string }>;
  events: Event[];
  onCreateEvent: (data: {
    name: string;
    track?: string;
    startDate: string;
    endDate: string;
    notes?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onDeleteEvent: (id: number) => Promise<{ ok: boolean; error?: string }>;
  onViewEvent: (id: number) => void;
}

export function SettingsPanel({ config, onSave, onReset, onClose, drivers, onCreateDriver, onDeleteDriver, events, onCreateEvent, onDeleteEvent, onViewEvent }: SettingsPanelProps) {
  const [draft, setDraft] = useState<AppConfig>(structuredClone(config));
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<
    "connection" | "gauges" | "calibration" | "finishLine" | "drivers" | "alerts" | "events"
  >("connection");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleExport = useCallback(() => {
    const json = JSON.stringify(draft, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "vtms-config.json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, [draft]);

  const handleImport = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result as string);
        const validationError = validateImportedConfig(parsed);
        if (validationError) {
          setError(`Invalid config file: ${validationError}`);
          return;
        }

        const imported = parsed as AppConfig;
        const summary = [
          `MQTT: ${imported.mqtt.url}`,
          `Camera: ${imported.camera?.whepUrl ?? "not set"}`,
          `Gauges: ${imported.gauges.length} (${imported.gauges.map((g) => g.label).join(", ")})`,
        ].join("\n");

        if (window.confirm(`Import this config?\n\n${summary}\n\nThis will replace the current settings in the form. You can review and Save, or Cancel to discard.`)) {
          setDraft(structuredClone(imported));
          setError(null);
        }
      } catch {
        setError("Failed to parse config file: invalid JSON");
      } finally {
        // Reset input so the same file can be re-imported
        e.target.value = "";
      }
    };
    reader.readAsText(file);
  }, []);

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const result = await onSave(draft);
      if (result.ok) {
        onClose();
      } else {
        setError(result.error ?? "Save failed");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unexpected error");
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setResetting(true);
    setError(null);
    try {
      const result = await onReset();
      if (result.ok && result.config) {
        setDraft(structuredClone(result.config));
      } else {
        setError(result.error ?? "Reset failed");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unexpected error");
    } finally {
      setResetting(false);
    }
  };

  const updateMqtt = (field: keyof MqttConfig, value: string) => {
    setDraft((d) => ({ ...d, mqtt: { ...d.mqtt, [field]: value } }));
  };

  const updateCamera = (field: keyof CameraConfig, value: string) => {
    setDraft((d) => ({ ...d, camera: { ...d.camera, [field]: value } }));
  };

  const updateSDR = (field: keyof SDRConfig, value: string) => {
    setDraft((d) => ({ ...d, sdr: { ...d.sdr, [field]: value } }));
  };

  const updateFinishLine = (
    point: "p1" | "p2",
    coord: "lat" | "lng",
    value: number,
  ) => {
    setDraft((d) => {
      const fl = d.finishLine ?? { p1: { lat: 0, lng: 0 }, p2: { lat: 0, lng: 0 } };
      return {
        ...d,
        finishLine: {
          ...fl,
          [point]: { ...fl[point], [coord]: value },
        },
      };
    });
  };

  const clearFinishLine = () => {
    setDraft((d) => ({ ...d, finishLine: null }));
  };

  const updateGauge = (index: number, field: string, value: string | number) => {
    setDraft((d) => {
      const gauges = [...d.gauges];
      gauges[index] = { ...gauges[index], [field]: value };
      return { ...d, gauges };
    });
  };

  const addGauge = () => {
    const id = `gauge_${Date.now()}`;
    const newGauge: GaugeConfigEntry = {
      id,
      topic: "",
      label: "New Gauge",
      min: 0,
      max: 100,
      unit: "",
    };
    setDraft((d) => ({ ...d, gauges: [...d.gauges, newGauge] }));
  };

  const removeGauge = (index: number) => {
    setDraft((d) => ({
      ...d,
      gauges: d.gauges.filter((_, i) => i !== index),
    }));
  };

  const moveGauge = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= draft.gauges.length) return;
    setDraft((d) => {
      const gauges = [...d.gauges];
      [gauges[index], gauges[target]] = [gauges[target], gauges[index]];
      return { ...d, gauges };
    });
  };

  const addZone = (gaugeIndex: number) => {
    setDraft((d) => {
      const gauges = [...d.gauges];
      const gauge = { ...gauges[gaugeIndex] };
      const zones = [...(gauge.zones ?? [])];
      zones.push({ from: gauge.min, to: gauge.max, color: "#4ade80" });
      gauge.zones = zones;
      gauges[gaugeIndex] = gauge;
      return { ...d, gauges };
    });
  };

  const removeZone = (gaugeIndex: number, zoneIndex: number) => {
    setDraft((d) => {
      const gauges = [...d.gauges];
      const gauge = { ...gauges[gaugeIndex] };
      const zones = [...(gauge.zones ?? [])];
      zones.splice(zoneIndex, 1);
      gauge.zones = zones.length > 0 ? zones : undefined;
      gauges[gaugeIndex] = gauge;
      return { ...d, gauges };
    });
  };

  const updateZone = (
    gaugeIndex: number,
    zoneIndex: number,
    field: string,
    value: string | number,
  ) => {
    setDraft((d) => {
      const gauges = [...d.gauges];
      const gauge = { ...gauges[gaugeIndex] };
      const zones = [...(gauge.zones ?? [])];
      zones[zoneIndex] = { ...zones[zoneIndex], [field]: value };
      gauge.zones = zones;
      gauges[gaugeIndex] = gauge;
      return { ...d, gauges };
    });
  };

  // ── Calibration helpers ──────────────────────────────────────────

  const addCalibration = () => {
    const entry: CalibrationEntry = { topic: "", scale: 1, offset: 0 };
    setDraft((d) => ({
      ...d,
      calibration: [...(d.calibration ?? []), entry],
    }));
  };

  const removeCalibration = (index: number) => {
    setDraft((d) => ({
      ...d,
      calibration: (d.calibration ?? []).filter((_, i) => i !== index),
    }));
  };

  const updateCalibration = (
    index: number,
    field: keyof CalibrationEntry,
    value: string | number | undefined,
  ) => {
    setDraft((d) => {
      const cal = [...(d.calibration ?? [])];
      cal[index] = { ...cal[index], [field]: value };
      return { ...d, calibration: cal };
    });
  };

  // ── Alert rule helpers ──────────────────────────────────────────

  const addAlertRule = () => {
    const id = `alert_${Date.now()}`;
    const newRule: AlertRule = {
      id,
      name: "New Alert",
      metric: "",
      enabled: true,
      condition: { type: "threshold", op: "gt", value: 0 },
      severity: "warning",
      cooldownMs: 30000,
    };
    setDraft((d) => ({ ...d, alerts: [...(d.alerts ?? []), newRule] }));
  };

  const removeAlertRule = (index: number) => {
    setDraft((d) => ({
      ...d,
      alerts: (d.alerts ?? []).filter((_, i) => i !== index),
    }));
  };

  const updateAlertRule = (index: number, field: keyof AlertRule, value: unknown) => {
    setDraft((d) => {
      const alerts = [...(d.alerts ?? [])];
      alerts[index] = { ...alerts[index], [field]: value } as AlertRule;
      return { ...d, alerts };
    });
  };

  const updateAlertCondition = (index: number, condition: AlertCondition) => {
    setDraft((d) => {
      const alerts = [...(d.alerts ?? [])];
      alerts[index] = { ...alerts[index], condition };
      return { ...d, alerts };
    });
  };

  return (
    <div className="settings-backdrop" onClick={onClose}>
      <div className="settings-panel" onClick={(e) => e.stopPropagation()}>
        <div className="settings-header">
          <h2>Settings</h2>
          <button className="settings-close-btn" onClick={onClose} aria-label="Close settings">
            &times;
          </button>
        </div>

        <div className="settings-tabs">
          <button
            className={`settings-tab ${activeTab === "connection" ? "active" : ""}`}
            onClick={() => setActiveTab("connection")}
          >
            Connection
          </button>
          <button
            className={`settings-tab ${activeTab === "gauges" ? "active" : ""}`}
            onClick={() => setActiveTab("gauges")}
          >
            Gauges
          </button>
          <button
            className={`settings-tab ${activeTab === "calibration" ? "active" : ""}`}
            onClick={() => setActiveTab("calibration")}
          >
            Calibration
          </button>
          <button
            className={`settings-tab ${activeTab === "finishLine" ? "active" : ""}`}
            onClick={() => setActiveTab("finishLine")}
          >
            Finish Line
          </button>
          <button
            className={`settings-tab ${activeTab === "drivers" ? "active" : ""}`}
            onClick={() => setActiveTab("drivers")}
          >
            Drivers
          </button>
          <button
            className={`settings-tab ${activeTab === "alerts" ? "active" : ""}`}
            onClick={() => setActiveTab("alerts")}
          >
            Alerts
          </button>
          <button
            className={`settings-tab ${activeTab === "events" ? "active" : ""}`}
            onClick={() => setActiveTab("events")}
          >
            Events
          </button>
        </div>

        <div className="settings-body">
          {activeTab === "connection" && (
            <div className="settings-section">
              <h3>MQTT</h3>
              <label className="settings-field">
                <span>Broker URL</span>
                <input
                  type="text"
                  value={draft.mqtt.url}
                  onChange={(e) => updateMqtt("url", e.target.value)}
                  placeholder="ws://host:port"
                />
              </label>
              <label className="settings-field">
                <span>Topic Prefix</span>
                <input
                  type="text"
                  value={draft.mqtt.topicPrefix}
                  onChange={(e) => updateMqtt("topicPrefix", e.target.value)}
                  placeholder="lemons/"
                />
              </label>

              <h3>Camera</h3>
              <label className="settings-field">
                <span>Mode</span>
                <select
                  value={draft.camera.mode}
                  onChange={(e) => updateCamera("mode", e.target.value)}
                >
                  <option value="webrtc">WebRTC (WHEP)</option>
                  <option value="mjpeg">MJPEG Stream</option>
                </select>
              </label>
              <label className="settings-field">
                <span>WHEP URL</span>
                <input
                  type="text"
                  value={draft.camera.whepUrl}
                  onChange={(e) => updateCamera("whepUrl", e.target.value)}
                  placeholder="http://host:1984/api/webrtc?src=cam"
                />
              </label>
              <label className="settings-field">
                <span>MJPEG URL</span>
                <input
                  type="text"
                  value={draft.camera.mjpegUrl}
                  onChange={(e) => updateCamera("mjpegUrl", e.target.value)}
                  placeholder="http://host:1984/api/stream.mjpeg?src=cam"
                />
              </label>

              <h3>SDR</h3>
              <label className="settings-field">
                <span>Audio WS URL</span>
                <input
                  type="text"
                  value={draft.sdr.audioWsUrl}
                  onChange={(e) => updateSDR("audioWsUrl", e.target.value)}
                  placeholder="ws://host:port"
                />
              </label>
            </div>
          )}

          {activeTab === "gauges" && (
            <div className="settings-section">
              {draft.gauges.map((gauge, i) => (
                <div key={gauge.id} className="settings-gauge-card">
                  <div className="settings-gauge-header">
                    <strong>{gauge.label || "Untitled"}</strong>
                    <div className="settings-gauge-actions">
                      <button
                        onClick={() => moveGauge(i, -1)}
                        disabled={i === 0}
                        aria-label="Move up"
                        title="Move up"
                      >
                        &uarr;
                      </button>
                      <button
                        onClick={() => moveGauge(i, 1)}
                        disabled={i === draft.gauges.length - 1}
                        aria-label="Move down"
                        title="Move down"
                      >
                        &darr;
                      </button>
                      <button
                        onClick={() => removeGauge(i)}
                        className="settings-remove-btn"
                        aria-label="Remove gauge"
                        title="Remove"
                      >
                        &times;
                      </button>
                    </div>
                  </div>
                  <div className="settings-gauge-fields">
                    <label className="settings-field">
                      <span>Label</span>
                      <input
                        type="text"
                        value={gauge.label}
                        onChange={(e) => updateGauge(i, "label", e.target.value)}
                      />
                    </label>
                    <label className="settings-field">
                      <span>MQTT Topic</span>
                      <input
                        type="text"
                        value={gauge.topic}
                        onChange={(e) => updateGauge(i, "topic", e.target.value)}
                        placeholder="lemons/RPM"
                      />
                    </label>
                    <div className="settings-field-row">
                      <label className="settings-field">
                        <span>Min</span>
                        <input
                          type="number"
                          value={gauge.min}
                          onChange={(e) => updateGauge(i, "min", Number(e.target.value))}
                        />
                      </label>
                      <label className="settings-field">
                        <span>Max</span>
                        <input
                          type="number"
                          value={gauge.max}
                          onChange={(e) => updateGauge(i, "max", Number(e.target.value))}
                        />
                      </label>
                      <label className="settings-field">
                        <span>Unit</span>
                        <input
                          type="text"
                          value={gauge.unit}
                          onChange={(e) => updateGauge(i, "unit", e.target.value)}
                          placeholder="rpm"
                        />
                      </label>
                      <label className="settings-field">
                        <span>Decimals</span>
                        <input
                          type="number"
                          min={0}
                          max={3}
                          value={gauge.decimals ?? 0}
                          onChange={(e) => updateGauge(i, "decimals", Number(e.target.value))}
                        />
                      </label>
                    </div>
                    </div>
                    <div className="settings-zones">
                      <div className="settings-zones-header">
                        <span className="settings-zones-label">Color Zones</span>
                        <button
                          className="settings-zone-add-btn"
                          onClick={() => addZone(i)}
                          type="button"
                        >
                          + Zone
                        </button>
                      </div>
                      {(gauge.zones ?? []).map((zone, zi) => (
                        <div key={zi} className="settings-zone-row">
                          <label className="settings-field">
                            <span>From</span>
                            <input
                              type="number"
                              value={zone.from}
                              onChange={(e) => updateZone(i, zi, "from", Number(e.target.value))}
                            />
                          </label>
                          <label className="settings-field">
                            <span>To</span>
                            <input
                              type="number"
                              value={zone.to}
                              onChange={(e) => updateZone(i, zi, "to", Number(e.target.value))}
                            />
                          </label>
                          <label className="settings-field settings-field-color">
                            <span>Color</span>
                            <div className="settings-color-input">
                              <input
                                type="color"
                                value={zone.color}
                                onChange={(e) => updateZone(i, zi, "color", e.target.value)}
                              />
                              <input
                                type="text"
                                value={zone.color}
                                onChange={(e) => updateZone(i, zi, "color", e.target.value)}
                                placeholder="#4ade80"
                                className="settings-color-text"
                              />
                            </div>
                          </label>
                          <button
                            className="settings-zone-remove-btn"
                            onClick={() => removeZone(i, zi)}
                            aria-label="Remove zone"
                            title="Remove zone"
                            type="button"
                          >
                            &times;
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
              ))}
              <button className="settings-add-btn" onClick={addGauge}>
                + Add Gauge
              </button>
            </div>
          )}

          {activeTab === "calibration" && (
            <div className="settings-section">
              <p className="settings-calibration-hint">
                Calibration transforms raw sensor values: <code>calibrated = (raw &times; scale) + offset</code>.
                Optional clamp bounds restrict the output range.
              </p>
              {(draft.calibration ?? []).map((entry, i) => (
                <div key={i} className="settings-gauge-card">
                  <div className="settings-gauge-header">
                    <strong>{entry.topic || "New Entry"}</strong>
                    <div className="settings-gauge-actions">
                      <button
                        onClick={() => removeCalibration(i)}
                        className="settings-remove-btn"
                        aria-label="Remove calibration entry"
                        title="Remove"
                      >
                        &times;
                      </button>
                    </div>
                  </div>
                  <div className="settings-gauge-fields">
                    <label className="settings-field">
                      <span>MQTT Topic</span>
                      <input
                        type="text"
                        value={entry.topic}
                        onChange={(e) => updateCalibration(i, "topic", e.target.value)}
                        placeholder="lemons/analog/fuel_level"
                      />
                    </label>
                    <div className="settings-field-row">
                      <label className="settings-field">
                        <span>Scale</span>
                        <input
                          type="number"
                          step="any"
                          value={entry.scale}
                          onChange={(e) => updateCalibration(i, "scale", Number(e.target.value))}
                        />
                      </label>
                      <label className="settings-field">
                        <span>Offset</span>
                        <input
                          type="number"
                          step="any"
                          value={entry.offset}
                          onChange={(e) => updateCalibration(i, "offset", Number(e.target.value))}
                        />
                      </label>
                    </div>
                    <div className="settings-field-row">
                      <label className="settings-field">
                        <span>Clamp Min</span>
                        <input
                          type="number"
                          step="any"
                          value={entry.clampMin ?? ""}
                          onChange={(e) =>
                            updateCalibration(
                              i,
                              "clampMin",
                              e.target.value === "" ? undefined : Number(e.target.value),
                            )
                          }
                          placeholder="none"
                        />
                      </label>
                      <label className="settings-field">
                        <span>Clamp Max</span>
                        <input
                          type="number"
                          step="any"
                          value={entry.clampMax ?? ""}
                          onChange={(e) =>
                            updateCalibration(
                              i,
                              "clampMax",
                              e.target.value === "" ? undefined : Number(e.target.value),
                            )
                          }
                          placeholder="none"
                        />
                      </label>
                    </div>
                  </div>
                </div>
              ))}
              <button className="settings-add-btn" onClick={addCalibration}>
                + Add Calibration Entry
              </button>
            </div>
          )}

          {activeTab === "finishLine" && (
            <div className="settings-section">
              <p className="settings-calibration-hint">
                Define a start/finish line using two GPS points. The lap timer will
                detect crossings between these points.
              </p>
              {draft.finishLine ? (
                <>
                  <h3>Point 1</h3>
                  <div className="settings-field-row">
                    <label className="settings-field">
                      <span>Latitude</span>
                      <input
                        type="number"
                        step="any"
                        value={draft.finishLine.p1.lat}
                        onChange={(e) => updateFinishLine("p1", "lat", Number(e.target.value))}
                      />
                    </label>
                    <label className="settings-field">
                      <span>Longitude</span>
                      <input
                        type="number"
                        step="any"
                        value={draft.finishLine.p1.lng}
                        onChange={(e) => updateFinishLine("p1", "lng", Number(e.target.value))}
                      />
                    </label>
                  </div>
                  <h3>Point 2</h3>
                  <div className="settings-field-row">
                    <label className="settings-field">
                      <span>Latitude</span>
                      <input
                        type="number"
                        step="any"
                        value={draft.finishLine.p2.lat}
                        onChange={(e) => updateFinishLine("p2", "lat", Number(e.target.value))}
                      />
                    </label>
                    <label className="settings-field">
                      <span>Longitude</span>
                      <input
                        type="number"
                        step="any"
                        value={draft.finishLine.p2.lng}
                        onChange={(e) => updateFinishLine("p2", "lng", Number(e.target.value))}
                      />
                    </label>
                  </div>
                  <button className="settings-remove-btn" onClick={clearFinishLine}>
                    Clear Finish Line
                  </button>
                </>
              ) : (
                <button className="settings-add-btn" onClick={() => updateFinishLine("p1", "lat", 0)}>
                  + Set Finish Line
                </button>
              )}
            </div>
          )}

          {activeTab === "drivers" && (
            <div className="settings-section">
              <p className="settings-calibration-hint">
                Manage the drivers for your team. Drivers are used for session
                tracking and event weekend planning.
              </p>
              <DriverManager
                drivers={drivers}
                onCreateDriver={onCreateDriver}
                onDeleteDriver={onDeleteDriver}
              />
            </div>
          )}

          {activeTab === "alerts" && (
            <div className="settings-section">
              <p className="settings-calibration-hint">
                Define alert rules that fire when sensor values meet specific conditions.
                Alerts are published to MQTT at <code>{"{prefix}"}alerts/{"{metric}"}</code>.
              </p>
              {(draft.alerts ?? []).map((rule, i) => (
                <div key={rule.id} className="settings-gauge-card">
                  <div className="settings-gauge-header">
                    <strong>{rule.name || "Untitled"}</strong>
                    <div className="settings-gauge-actions">
                      <label className="settings-toggle">
                        <input
                          type="checkbox"
                          checked={rule.enabled}
                          onChange={(e) => updateAlertRule(i, "enabled", e.target.checked)}
                        />
                        <span className="settings-toggle-label">
                          {rule.enabled ? "On" : "Off"}
                        </span>
                      </label>
                      <button
                        onClick={() => removeAlertRule(i)}
                        className="settings-remove-btn"
                        aria-label="Remove alert rule"
                        title="Remove"
                      >
                        &times;
                      </button>
                    </div>
                  </div>
                  <div className="settings-gauge-fields">
                    <label className="settings-field">
                      <span>Name</span>
                      <input
                        type="text"
                        value={rule.name}
                        onChange={(e) => updateAlertRule(i, "name", e.target.value)}
                      />
                    </label>
                    <label className="settings-field">
                      <span>Metric / Topic Suffix</span>
                      <input
                        type="text"
                        value={rule.metric}
                        onChange={(e) => updateAlertRule(i, "metric", e.target.value)}
                        placeholder="COOLANT_TEMP"
                      />
                    </label>
                    <div className="settings-field-row">
                      <label className="settings-field">
                        <span>Severity</span>
                        <select
                          value={rule.severity}
                          onChange={(e) =>
                            updateAlertRule(i, "severity", e.target.value as AlertSeverity)
                          }
                        >
                          <option value="info">Info</option>
                          <option value="warning">Warning</option>
                          <option value="critical">Critical</option>
                        </select>
                      </label>
                      <label className="settings-field">
                        <span>Cooldown (seconds)</span>
                        <input
                          type="number"
                          min={0}
                          value={rule.cooldownMs / 1000}
                          onChange={(e) =>
                            updateAlertRule(i, "cooldownMs", Number(e.target.value) * 1000)
                          }
                        />
                      </label>
                    </div>
                    <label className="settings-field">
                      <span>Custom Message (optional)</span>
                      <input
                        type="text"
                        value={rule.message ?? ""}
                        onChange={(e) =>
                          updateAlertRule(i, "message", e.target.value || undefined)
                        }
                        placeholder="Auto-generated if blank"
                      />
                    </label>
                    <fieldset className="settings-condition">
                      <legend>Condition</legend>
                      <div className="settings-field-row">
                        <label className="settings-field">
                          <span>Type</span>
                          <select
                            value={rule.condition.type}
                            onChange={(e) => {
                              const t = e.target.value as AlertCondition["type"];
                              if (t === "threshold") {
                                updateAlertCondition(i, { type: "threshold", op: "gt", value: 0 });
                              } else if (t === "rate") {
                                updateAlertCondition(i, { type: "rate", op: "gt", perSecond: 1 });
                              } else {
                                updateAlertCondition(i, {
                                  type: "session_relative",
                                  op: "gt",
                                  percent: 10,
                                });
                              }
                            }}
                          >
                            <option value="threshold">Threshold</option>
                            <option value="rate">Rate of Change</option>
                            <option value="session_relative">Session Relative</option>
                          </select>
                        </label>
                        <label className="settings-field">
                          <span>Operator</span>
                          <select
                            value={rule.condition.op}
                            onChange={(e) => {
                              const op = e.target.value as ComparisonOp | "gt" | "lt";
                              updateAlertCondition(i, { ...rule.condition, op } as AlertCondition);
                            }}
                          >
                            {rule.condition.type === "threshold" ? (
                              <>
                                <option value="gt">&gt;</option>
                                <option value="lt">&lt;</option>
                                <option value="gte">&ge;</option>
                                <option value="lte">&le;</option>
                              </>
                            ) : (
                              <>
                                <option value="gt">&gt;</option>
                                <option value="lt">&lt;</option>
                              </>
                            )}
                          </select>
                        </label>
                        {rule.condition.type === "threshold" && (
                          <label className="settings-field">
                            <span>Value</span>
                            <input
                              type="number"
                              value={rule.condition.value}
                              onChange={(e) =>
                                updateAlertCondition(i, {
                                  type: "threshold",
                                  op: rule.condition.op as ThresholdCondition["op"],
                                  value: Number(e.target.value),
                                })
                              }
                            />
                          </label>
                        )}
                        {rule.condition.type === "rate" && (
                          <label className="settings-field">
                            <span>Per Second</span>
                            <input
                              type="number"
                              step={0.1}
                              value={rule.condition.perSecond}
                              onChange={(e) =>
                                updateAlertCondition(i, {
                                  type: "rate",
                                  op: rule.condition.op as RateCondition["op"],
                                  perSecond: Number(e.target.value),
                                })
                              }
                            />
                          </label>
                        )}
                        {rule.condition.type === "session_relative" && (
                          <label className="settings-field">
                            <span>Percent</span>
                            <input
                              type="number"
                              step={0.5}
                              value={rule.condition.percent}
                              onChange={(e) =>
                                updateAlertCondition(i, {
                                  type: "session_relative",
                                  op: rule.condition.op as SessionRelativeCondition["op"],
                                  percent: Number(e.target.value),
                                })
                              }
                            />
                          </label>
                        )}
                      </div>
                    </fieldset>
                  </div>
                </div>
              ))}
              <button className="settings-add-btn" onClick={addAlertRule}>
                + Add Alert Rule
              </button>
            </div>
          )}

          {activeTab === "events" && (
            <div className="settings-section">
              <p className="settings-calibration-hint">
                Manage race weekend events. Click an event to view its full
                detail including schedule, sessions, and checklists.
              </p>
              <EventManager
                events={events}
                onCreateEvent={onCreateEvent}
                onDeleteEvent={onDeleteEvent}
                onViewEvent={onViewEvent}
              />
            </div>
          )}
        </div>

        {error && <div className="settings-error">{error}</div>}

        <div className="settings-footer">
          <div className="settings-footer-left">
            <button className="settings-btn settings-btn-secondary" onClick={handleReset} disabled={saving || resetting}>
              {resetting ? "Resetting..." : "Reset to Defaults"}
            </button>
            <button className="settings-btn settings-btn-secondary" onClick={handleExport} disabled={saving || resetting}>
              Export
            </button>
            <button className="settings-btn settings-btn-secondary" onClick={() => fileInputRef.current?.click()} disabled={saving || resetting}>
              Import
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              onChange={handleImport}
              style={{ display: "none" }}
              aria-label="Import config file"
            />
          </div>
          <div className="settings-footer-right">
            <button className="settings-btn settings-btn-secondary" onClick={onClose} disabled={saving || resetting}>
              Cancel
            </button>
            <button className="settings-btn settings-btn-primary" onClick={handleSave} disabled={saving || resetting}>
              {saving ? "Saving..." : "Save"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Event Manager (inline, reuses settings card styling) ──────────

function EventManager({
  events,
  onCreateEvent,
  onDeleteEvent,
  onViewEvent,
}: {
  events: Event[];
  onCreateEvent: (data: {
    name: string;
    track?: string;
    startDate: string;
    endDate: string;
    notes?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onDeleteEvent: (id: number) => Promise<{ ok: boolean; error?: string }>;
  onViewEvent: (id: number) => void;
}) {
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newTrack, setNewTrack] = useState("");
  const [newStart, setNewStart] = useState("");
  const [newEnd, setNewEnd] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async () => {
    if (!newName.trim() || !newStart || !newEnd) return;
    setBusy(true);
    setError(null);
    const result = await onCreateEvent({
      name: newName.trim(),
      track: newTrack.trim() || undefined,
      startDate: newStart,
      endDate: newEnd,
    });
    if (!result.ok) {
      setError(result.error ?? "Failed to create event");
    } else {
      setNewName("");
      setNewTrack("");
      setNewStart("");
      setNewEnd("");
      setCreating(false);
    }
    setBusy(false);
  };

  const handleDelete = async (id: number, name: string) => {
    if (!window.confirm(`Delete event "${name}"? This cannot be undone.`)) return;
    setBusy(true);
    setError(null);
    const result = await onDeleteEvent(id);
    if (!result.ok) {
      setError(result.error ?? "Failed to delete event");
    }
    setBusy(false);
  };

  return (
    <div className="event-manager">
      {events.length === 0 && !creating && (
        <div className="checklists-no-templates">
          No events yet. Create one to get started.
        </div>
      )}

      {events.map((ev) => (
        <div key={ev.id} className="settings-gauge-card">
          <div className="settings-gauge-header">
            <strong>{ev.name}</strong>
            <div className="settings-gauge-actions">
              <button
                onClick={() => onViewEvent(ev.id)}
                title="View event detail"
              >
                Open
              </button>
              <button
                onClick={() => handleDelete(ev.id, ev.name)}
                className="settings-remove-btn"
                disabled={busy}
                title="Delete event"
              >
                &times;
              </button>
            </div>
          </div>
          <div className="settings-gauge-fields">
            {ev.track && (
              <span className="event-manager-meta">Track: {ev.track}</span>
            )}
            <span className="event-manager-meta">
              {new Date(ev.start_date).toLocaleDateString()} &ndash;{" "}
              {new Date(ev.end_date).toLocaleDateString()}
            </span>
          </div>
        </div>
      ))}

      {creating ? (
        <div className="settings-gauge-card">
          <div className="settings-gauge-fields">
            <label className="settings-field">
              <span>Event Name</span>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Weekend at Thunderhill"
              />
            </label>
            <label className="settings-field">
              <span>Track (optional)</span>
              <input
                type="text"
                value={newTrack}
                onChange={(e) => setNewTrack(e.target.value)}
                placeholder="Thunderhill Raceway"
              />
            </label>
            <div className="settings-field-row">
              <label className="settings-field">
                <span>Start Date</span>
                <input
                  type="date"
                  value={newStart}
                  onChange={(e) => setNewStart(e.target.value)}
                />
              </label>
              <label className="settings-field">
                <span>End Date</span>
                <input
                  type="date"
                  value={newEnd}
                  onChange={(e) => setNewEnd(e.target.value)}
                />
              </label>
            </div>
            {error && <div className="settings-error">{error}</div>}
            <div className="settings-field-row">
              <button
                className="settings-btn settings-btn-primary"
                onClick={handleCreate}
                disabled={busy || !newName.trim() || !newStart || !newEnd}
              >
                {busy ? "Creating..." : "Create"}
              </button>
              <button
                className="settings-btn settings-btn-secondary"
                onClick={() => {
                  setCreating(false);
                  setError(null);
                }}
                disabled={busy}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : (
        <button className="settings-add-btn" onClick={() => setCreating(true)}>
          + Add Event
        </button>
      )}
    </div>
  );
}
