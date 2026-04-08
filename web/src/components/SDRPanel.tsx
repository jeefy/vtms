import { useState, useEffect } from "react";
import type { SDRState, TranscriptionLine, SDRControlAction, ScanResultItem, ScanConfig } from "../types/sdr";
import type { MqttConnectionStatus } from "../types/telemetry";
import { SignalMeter } from "./SignalMeter";
import { SDRControls } from "./SDRControls";
import { TranscriptionLog } from "./TranscriptionLog";
import { SDRAudioPlayer } from "./SDRAudioPlayer";
import { ScanDialog } from "./ScanDialog";
import { ScanResults } from "./ScanResults";
import { RecordingsPanel } from "./RecordingsPanel";

interface SDRPanelProps {
  /** SDR state from useSDR hook */
  state: SDRState;
  /** Transcription lines from useSDR hook */
  transcriptions: TranscriptionLine[];
  /** MQTT connection status */
  connectionStatus: MqttConnectionStatus;
  /** Publish a control command */
  onPublish: (action: SDRControlAction, value: string | number | Record<string, unknown>) => void;
  /** WebSocket URL for audio streaming */
  audioWsUrl: string;
  /** Base URL of the VTMS server for API calls */
  serverUrl: string;
  /** Callback to clear transcription log */
  onClearTranscriptions?: () => void;
  
  // Scan props
  scanStatus: "idle" | "scanning" | "complete" | "error";
  scanProgress: number | null;
  scanResults: ScanResultItem[];
  onStartScan: (config: ScanConfig) => void;
  onCancelScan: () => void;
}

/**
 * SDR panel container that assembles SignalMeter, SDRControls,
 * TranscriptionLog, SDRAudioPlayer, and Scan UI.
 *
 * Shows "SDR Offline" overlay when the session is not active.
 */
export function SDRPanel({
  state,
  transcriptions,
  connectionStatus,
  onPublish,
  audioWsUrl,
  serverUrl,
  onClearTranscriptions,
  scanStatus,
  scanProgress,
  scanResults,
  onStartScan,
  onCancelScan,
}: SDRPanelProps) {
  const [showScanDialog, setShowScanDialog] = useState(false);
  
  const isActive = state.status === "recording" && connectionStatus === "connected";
  const isReconnecting = state.status === "reconnecting" && connectionStatus === "connected";
  const isScanning = scanStatus === "scanning";
  const isK1Pro = state.audio_source === "k1pro";

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      // Don't capture when typing in inputs
      if (
        document.activeElement?.tagName === "INPUT" ||
        document.activeElement?.tagName === "SELECT" ||
        document.activeElement?.tagName === "TEXTAREA"
      ) return;
      
      switch (e.key) {
        case "+":
        case "=":
          if (!isK1Pro) onPublish("set_gain", typeof state.gain === "number" ? Math.min(50, state.gain + 1) : 20);
          break;
        case "-":
          if (!isK1Pro) onPublish("set_gain", typeof state.gain === "number" ? Math.max(0, state.gain - 1) : 20);
          break;
        case "s":
          onPublish("set_squelch", (state.squelch_db ?? -30) - 1);
          break;
        case "S":
          onPublish("set_squelch", (state.squelch_db ?? -30) + 1);
          break;
        case "a":
          if (!isK1Pro) onPublish("autotune", "");
          break;
        case " ":
          e.preventDefault();
          onPublish("set_recording", state.recording ? "false" : "true");
          break;
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [state, onPublish]);

  return (
    <div className="sdr-panel">
      <div className="sdr-panel__header">
        <h2 className="sdr-panel__title">{isK1Pro ? "Radio Monitor" : "SDR Radio"}</h2>
        <div className="sdr-panel__header-actions">
          <span className="sdr-panel__kbd-hint" title={isK1Pro ? "Keyboard: s/S squelch, Space rec" : "Keyboard: +/- gain, s/S squelch, a autotune, Space rec"}>⌨</span>
          {!isK1Pro && (isScanning ? (
            <button
              className="sdr-panel__scan-btn sdr-panel__scan-btn--cancel"
              onClick={onCancelScan}
            >
              Stop Scan {scanProgress !== null ? `(${scanProgress}%)` : ""}
            </button>
          ) : (
            <button
              className="sdr-panel__scan-btn"
              onClick={() => setShowScanDialog(true)}
              disabled={connectionStatus !== "connected"}
            >
              Scan
            </button>
          ))}
        </div>
      </div>

      {isReconnecting && (
        <div className="sdr-panel__reconnecting">
          <span className="sdr-reconnecting-dot" />
          Reconnecting&hellip;
        </div>
      )}

      {!isActive && !isReconnecting && (
        <div className="sdr-panel__offline">
          {connectionStatus !== "connected" ? "MQTT Disconnected" : "SDR Offline"}
        </div>
      )}

      <SignalMeter
        signalPower={state.signal_power}
        squelchDb={state.squelch_db}
        squelchOpen={state.squelch_open}
      />

      {isScanning && scanProgress !== null && (
        <div className="scan-results__progress-container">
          <div 
            className="scan-results__progress signal-meter__track" 
            style={{ width: `${scanProgress}%` }} 
          />
        </div>
      )}

      <SDRControls
        freq={state.freq}
        mod={state.mod}
        squelchDb={state.squelch_db}
        gain={state.gain}
        ppm={state.ppm}
        isActive={isActive}
        recording={state.recording}
        autotuneStatus={state.autotune_status}
        onPublish={onPublish}
        isK1Pro={isK1Pro}
      />

      <SDRAudioPlayer wsUrl={audioWsUrl} isActive={isActive} />

      <TranscriptionLog lines={transcriptions} onClear={onClearTranscriptions} />

      <RecordingsPanel serverUrl={serverUrl} />

      {!isK1Pro && scanResults.length > 0 && (
        <ScanResults
          results={scanResults}
          onTune={(freq) => onPublish("set_freq", freq)}
        />
      )}

      {!isK1Pro && showScanDialog && (
        <ScanDialog
          initialFreqHz={state.freq || 144000000}
          onClose={() => setShowScanDialog(false)}
          onStart={onStartScan}
        />
      )}
    </div>
  );
}
