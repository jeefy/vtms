import { useState, useEffect, useCallback } from "react";
import type { SDRControlAction } from "../types/sdr";

interface Preset {
  name: string;
  freq: string;
  mod?: string;
  gain?: number | string;
  squelch?: number;
  label?: string;
}

interface PresetSelectorProps {
  onPublish: (action: SDRControlAction, value: string | number | Record<string, unknown>) => void;
  isActive: boolean;
}

export function PresetSelector({ onPublish, isActive }: PresetSelectorProps) {
  const [presets, setPresets] = useState<Preset[]>([]);
  const [activePreset, setActivePreset] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/config")
      .then((r) => r.json())
      .then((cfg) => {
        if (cfg?.sdr?.presets) {
          setPresets(cfg.sdr.presets);
        }
      })
      .catch(() => {/* no presets available */});
  }, []);

  const applyPreset = useCallback(
    (preset: Preset) => {
      setActivePreset(preset.name);
      // Parse frequency — assume it contains M/k suffix or raw MHz
      const freqStr = preset.freq;
      let freqHz: number;
      const lower = freqStr.toLowerCase();
      if (lower.endsWith("m") || lower.endsWith("mhz")) {
        freqHz = Math.round(parseFloat(freqStr) * 1_000_000);
      } else if (lower.endsWith("k") || lower.endsWith("khz")) {
        freqHz = Math.round(parseFloat(freqStr) * 1_000);
      } else {
        freqHz = Math.round(parseFloat(freqStr));
      }
      if (!isNaN(freqHz)) onPublish("set_freq", freqHz);
      if (preset.mod) onPublish("set_mod", preset.mod);
      if (preset.gain != null) onPublish("set_gain", preset.gain);
      if (preset.squelch != null) onPublish("set_squelch", preset.squelch);
    },
    [onPublish],
  );

  if (presets.length === 0) return null;

  return (
    <div className="sdr-controls__presets">
      <span className="sdr-controls__presets-label">Presets</span>
      <div className="sdr-controls__presets-list">
        {presets.map((p) => (
          <button
            key={p.name}
            className={`sdr-controls__preset-btn ${activePreset === p.name ? "sdr-controls__preset-btn--active" : ""}`}
            onClick={() => applyPreset(p)}
            disabled={!isActive}
            title={`${p.freq} ${p.mod ?? "fm"}`.toUpperCase()}
          >
            {p.name}
          </button>
        ))}
      </div>
    </div>
  );
}