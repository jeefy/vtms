import { useState, useEffect } from "react";
import type { FormEvent } from "react";
import type { ScanConfig, ScanMode } from "../types/sdr";

interface ScanDialogProps {
  onClose: () => void;
  onStart: (config: ScanConfig) => void;
  initialFreqHz?: number;
}

export function ScanDialog({ onClose, onStart, initialFreqHz }: ScanDialogProps) {
  const [mode, setMode] = useState<ScanMode>("active");
  const [startFreq, setStartFreq] = useState<string>(((initialFreqHz ? initialFreqHz : 144000000) / 1000000).toString());
  const [endFreq, setEndFreq] = useState<string>(((initialFreqHz ? initialFreqHz : 148000000) / 1000000).toString());
  const [step, setStep] = useState<string>("25");
  const [threshold, setThreshold] = useState<string>("-30");
  const [duration, setDuration] = useState<string>("300");

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onStart({
      mode,
      start_hz: Math.round(parseFloat(startFreq) * 1000000),
      end_hz: Math.round(parseFloat(endFreq) * 1000000),
      step_hz: Math.round(parseFloat(step) * 1000),
      threshold_db: parseFloat(threshold),
      ...(mode !== "active" ? { duration_sec: parseInt(duration, 10) } : {}),
    });
    onClose();
  };

  return (
    <div className="scan-dialog" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="scan-dialog__content">
        <h3 className="scan-dialog__title">Start SDR Scan</h3>
        <form onSubmit={handleSubmit} className="scan-dialog__form">
          <div className="scan-dialog__field">
            <label>Mode</label>
            <select value={mode} onChange={(e) => setMode(e.target.value as ScanMode)} className="sdr-controls__freq-input">
              <option value="active">Active Frequencies</option>
              <option value="clear">Clear Frequencies</option>
              <option value="recommend">Recommend</option>
            </select>
          </div>

          <div className="scan-dialog__row">
            <div className="scan-dialog__field">
              <label>Start Freq (MHz)</label>
              <input type="number" step="0.001" value={startFreq} onChange={(e) => setStartFreq(e.target.value)} required className="sdr-controls__freq-input" />
            </div>
            <div className="scan-dialog__field">
              <label>End Freq (MHz)</label>
              <input type="number" step="0.001" value={endFreq} onChange={(e) => setEndFreq(e.target.value)} required className="sdr-controls__freq-input" />
            </div>
          </div>

          <div className="scan-dialog__row">
            <div className="scan-dialog__field">
              <label>Step Size (kHz)</label>
              <input type="number" step="0.1" value={step} onChange={(e) => setStep(e.target.value)} required className="sdr-controls__freq-input" />
            </div>
            <div className="scan-dialog__field">
              <label>Threshold (dB)</label>
              <input type="number" step="1" value={threshold} onChange={(e) => setThreshold(e.target.value)} required className="sdr-controls__freq-input" />
            </div>
          </div>

          {mode !== "active" && (
            <div className="scan-dialog__field">
              <label>Duration (sec)</label>
              <input type="number" step="1" value={duration} onChange={(e) => setDuration(e.target.value)} required className="sdr-controls__freq-input" />
            </div>
          )}

          <div className="scan-dialog__actions">
            <button type="button" onClick={onClose} className="scan-dialog__btn scan-dialog__btn--cancel">Cancel</button>
            <button type="submit" className="scan-dialog__btn scan-dialog__btn--start">Start Scan</button>
          </div>
        </form>
      </div>
    </div>
  );
}
