import { useCallback, useState, useEffect, useRef } from "react";
import type { SDRControlAction } from "../types/sdr";
import { PresetSelector } from "./PresetSelector";

/** Debounce delay for slider MQTT publishes (ms) */
const SLIDER_DEBOUNCE_MS = 150;

const RTL_SDR_MIN_MHZ = 24;
const RTL_SDR_MAX_MHZ = 1766;

interface SDRControlsProps {
  /** Current tuned frequency in Hz */
  freq: number | null;
  /** Current modulation type */
  mod: string | null;
  /** Current squelch threshold in dB */
  squelchDb: number | null;
  /** Current gain setting */
  gain: number | string | null;
  /** Current PPM correction */
  ppm: number | null;
  /** Whether the SDR session is active */
  isActive: boolean;
  /** Whether the SDR is currently recording */
  recording: boolean;
  /** Autotune status message from backend */
  autotuneStatus: string | null;
  /** Publish a control command to MQTT */
  onPublish: (action: SDRControlAction, value: string | number | Record<string, unknown>) => void;
  /** K1 PRO mode — hide SDR-specific tuning controls */
  isK1Pro?: boolean;
}

function freqToMhz(hz: number): string {
  return (hz / 1_000_000).toFixed(4);
}

/**
 * SDR control panel with frequency input, modulation selector,
 * recording toggle, squelch/gain/PPM sliders, and an autotune button.
 *
 * Publishes control messages via the `onPublish` callback.
 */
export function SDRControls({
  freq,
  mod,
  squelchDb,
  gain,
  ppm,
  isActive,
  recording,
  autotuneStatus,
  onPublish,
  isK1Pro = false,
}: SDRControlsProps) {
  const [freqInput, setFreqInput] = useState(freq != null ? freqToMhz(freq) : "");
  const [freqError, setFreqError] = useState<string | null>(null);
  const [autotuning, setAutotuning] = useState(false);

  // Debounce timers for sliders to avoid flooding MQTT
  const squelchTimer = useRef<ReturnType<typeof setTimeout>>(null);
  const gainTimer = useRef<ReturnType<typeof setTimeout>>(null);
  const ppmTimer = useRef<ReturnType<typeof setTimeout>>(null);

  useEffect(() => {
    if (freq != null) {
      setFreqInput(freqToMhz(freq));
    }
  }, [freq]);

  // Clear autotuning spinner when we get a result back
  useEffect(() => {
    if (autotuneStatus && autotuneStatus !== "Analyzing signal...") {
      setAutotuning(false);
    }
  }, [autotuneStatus]);

  const handleFreqSubmit = useCallback(() => {
    const mhz = parseFloat(freqInput);
    if (!isNaN(mhz) && mhz > 0) {
      onPublish("set_freq", Math.round(mhz * 1_000_000));
    }
  }, [freqInput, onPublish]);

  const handleFreqKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") {
        handleFreqSubmit();
      }
    },
    [handleFreqSubmit],
  );

  const handleModChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      onPublish("set_mod", e.target.value.toLowerCase());
    },
    [onPublish],
  );

  const handleRecordingToggle = useCallback(() => {
    onPublish("set_recording", recording ? "false" : "true");
  }, [recording, onPublish]);

  const handleSquelchChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const val = parseFloat(e.target.value);
      if (squelchTimer.current) clearTimeout(squelchTimer.current);
      squelchTimer.current = setTimeout(() => onPublish("set_squelch", val), SLIDER_DEBOUNCE_MS);
    },
    [onPublish],
  );

  const handleGainChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const val = parseFloat(e.target.value);
      if (gainTimer.current) clearTimeout(gainTimer.current);
      gainTimer.current = setTimeout(() => onPublish("set_gain", val), SLIDER_DEBOUNCE_MS);
    },
    [onPublish],
  );

  const handlePpmChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const val = parseInt(e.target.value, 10);
      if (ppmTimer.current) clearTimeout(ppmTimer.current);
      ppmTimer.current = setTimeout(() => onPublish("set_ppm", val), SLIDER_DEBOUNCE_MS);
    },
    [onPublish],
  );

  const handleAutotune = useCallback(() => {
    setAutotuning(true);
    onPublish("autotune", "");
  }, [onPublish]);

  const isAutoGain = typeof gain === "string" && gain === "auto";

  const handleGainToggle = useCallback(() => {
    if (isAutoGain) {
      // Switch to manual gain at a reasonable default
      onPublish("set_gain", 20);
    } else {
      onPublish("set_gain", "auto");
    }
  }, [isAutoGain, onPublish]);

  const numericGain = typeof gain === "number" ? gain : 0;

  // Show autotune result briefly (auto-clear after 8s)
  const [showAutotuneResult, setShowAutotuneResult] = useState(false);
  useEffect(() => {
    if (autotuneStatus && autotuneStatus !== "Analyzing signal...") {
      setShowAutotuneResult(true);
      const timer = setTimeout(() => setShowAutotuneResult(false), 8000);
      return () => clearTimeout(timer);
    }
    setShowAutotuneResult(false);
  }, [autotuneStatus]);

  return (
    <div className="sdr-controls">
      {!isK1Pro && (
        <>
          <div className="sdr-controls__freq">
            <input
              type="text"
              className={`sdr-controls__freq-input ${freqError ? "sdr-controls__freq-input--error" : ""}`}
              value={freqInput}
              onChange={(e) => {
                const val = e.target.value;
                setFreqInput(val);
                const mhz = parseFloat(val);
                if (val && !isNaN(mhz) && (mhz < RTL_SDR_MIN_MHZ || mhz > RTL_SDR_MAX_MHZ)) {
                  setFreqError(`Range: ${RTL_SDR_MIN_MHZ}–${RTL_SDR_MAX_MHZ} MHz`);
                } else {
                  setFreqError(null);
                }
              }}
              onKeyDown={handleFreqKeyDown}
              disabled={!isActive}
              aria-label="Frequency in MHz"
            />
            <span className="sdr-controls__freq-unit">MHz</span>
            <button
              className="sdr-controls__freq-set"
              onClick={handleFreqSubmit}
              disabled={!isActive}
            >
              Set
            </button>
          </div>
          {freqError && <span className="sdr-controls__freq-error">{freqError}</span>}

          <div className="sdr-controls__row">
            <label className="sdr-controls__mod-label">
              <span>Modulation</span>
              <select
                className="sdr-controls__mod-select"
                value={mod?.toLowerCase() ?? "fm"}
                onChange={handleModChange}
                disabled={!isActive}
              >
                <option value="fm">FM</option>
                <option value="am">AM</option>
                <option value="ssb">SSB</option>
              </select>
            </label>

            <button
              className={`sdr-controls__recording-toggle ${recording ? "sdr-controls__recording-toggle--active" : ""}`}
              onClick={handleRecordingToggle}
              disabled={!isActive}
            >
              {recording ? "Recording" : "Paused"}
            </button>
          </div>
        </>
      )}

      {isK1Pro && (
        <div className="sdr-controls__row">
          <button
            className={`sdr-controls__recording-toggle ${recording ? "sdr-controls__recording-toggle--active" : ""}`}
            onClick={handleRecordingToggle}
            disabled={!isActive}
          >
            {recording ? "Recording" : "Paused"}
          </button>
        </div>
      )}

      <div className="sdr-controls__sliders">
        <label className="sdr-controls__slider">
          <span>Squelch</span>
          <input
            type="range"
            min={-60}
            max={0}
            step={0.5}
            value={squelchDb ?? -30}
            onChange={handleSquelchChange}
            disabled={!isActive}
          />
          <span className="sdr-controls__slider-value">
            {squelchDb != null ? `${squelchDb.toFixed(1)} dB` : "\u2014"}
          </span>
        </label>

        {!isK1Pro && (
          <>
            <label className="sdr-controls__slider">
              <span className="sdr-controls__slider-header">
                <span>Gain</span>
                <button
                  className={`sdr-controls__gain-mode ${isAutoGain ? "sdr-controls__gain-mode--auto" : ""}`}
                  onClick={handleGainToggle}
                  disabled={!isActive}
                  title={isAutoGain ? "Switch to manual gain" : "Switch to auto gain"}
                >
                  {isAutoGain ? "Auto" : "Manual"}
                </button>
              </span>
              <input
                type="range"
                min={0}
                max={50}
                step={1}
                value={numericGain}
                onChange={handleGainChange}
                disabled={!isActive || isAutoGain}
              />
              <span className="sdr-controls__slider-value">
                {gain != null ? (typeof gain === "string" ? gain : `${gain}`) : "\u2014"}
              </span>
            </label>

            <label className="sdr-controls__slider">
              <span>PPM</span>
              <input
                type="range"
                min={-100}
                max={100}
                step={1}
                value={ppm ?? 0}
                onChange={handlePpmChange}
                disabled={!isActive}
              />
              <span className="sdr-controls__slider-value">{ppm ?? 0}</span>
            </label>
          </>
        )}
      </div>

      {!isK1Pro && (
        <div className="sdr-controls__autotune-row">
          <button
            className={`sdr-controls__autotune ${autotuning ? "sdr-controls__autotune--running" : ""}`}
            onClick={handleAutotune}
            disabled={!isActive || autotuning}
            title="Auto-tune gain, squelch, and modulation"
          >
            {autotuning ? "Tuning..." : "Autotune"}
          </button>
          {showAutotuneResult && autotuneStatus && (
            <span className="sdr-controls__autotune-result">
              {autotuneStatus}
            </span>
          )}
        </div>
      )}

      {!isK1Pro && <PresetSelector onPublish={onPublish} isActive={isActive} />}
    </div>
  );
}
