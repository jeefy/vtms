import { useState, useCallback } from "react";
import { Layout } from "./components/Layout";
import { StatusBar } from "./components/StatusBar";
import { MapView } from "./components/MapView";
import { GaugePanel } from "./components/GaugePanel";
import { CameraView } from "./components/CameraView";
import { SDRPanel } from "./components/SDRPanel";
import { SettingsPanel } from "./components/SettingsPanel";
import { LapTimerPanel } from "./components/LapTimerPanel";
import { DTCPanel } from "./components/DTCPanel";
import { FirmwarePanel } from "./components/FirmwarePanel";
import { AlertPanel } from "./components/AlertPanel";
import { AlertToast } from "./components/AlertToast";
import { MqttProvider } from "./contexts/MqttContext";
import { useTelemetry } from "./hooks/useTelemetry";
import { useCamera } from "./hooks/useCamera";
import { useSDR } from "./hooks/useSDR";
import { useConfig } from "./hooks/useConfig";
import { useLapTimer } from "./hooks/useLapTimer";
import { useFirmware } from "./hooks/useFirmware";
import { useAlerts } from "./hooks/useAlerts";
import "./App.css";

function AppContent() {
  const { config, loading, saveConfig, resetToDefaults } = useConfig();
  const [settingsOpen, setSettingsOpen] = useState(false);

  const { metrics, gps, trail, dtcs, connectionStatus, publish } =
    useTelemetry(config.mqtt.topicPrefix, config.calibration);
  // Don't attempt WHEP connection until server config has loaded;
  // the default config has localhost URLs that will fail from remote browsers.
  // Also skip WHEP entirely in MJPEG mode.
  const camera = useCamera(
    loading || config.camera.mode !== "webrtc" ? "" : config.camera.whepUrl
  );
  const sdr = useSDR(config.mqtt.topicPrefix);

  // Lap timer — driven by live GPS + optional finish line from config
  const finishLine = config.finishLine ?? null;
  const lapTimer = useLapTimer(gps, finishLine);

  // Firmware status — tracks device firmware hashes via MQTT
  const firmware = useFirmware(config.mqtt.topicPrefix);

  // Alert engine — evaluates rules against live telemetry
  const { alerts, toasts, acknowledgeAlert, dismissToast, clearAlerts } =
    useAlerts(config.alerts ?? [], metrics);

  const hasGpsFix = gps.latitude !== null && gps.longitude !== null;

  // DTC clear: publish a command on the MQTT clear topic
  const handleClearDtcs = useCallback(() => {
    publish(`${config.mqtt.topicPrefix}DTC/clear`, "1");
  }, [publish, config.mqtt.topicPrefix]);

  return (
    <>
      <Layout
        statusBar={
          <StatusBar
            connectionStatus={connectionStatus}
            hasGpsFix={hasGpsFix}
            dtcs={dtcs}
            sdrStatus={sdr.status}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        }
        camera={
          <CameraView
            videoRef={camera.videoRef}
            status={camera.status}
            mode={config.camera.mode}
            mjpegUrl={config.camera.mjpegUrl}
          />
        }
        map={<MapView gps={gps} trail={trail} />}
        gauges={
          <GaugePanel
            metrics={metrics}
            gauges={config.gauges}
            topicPrefix={config.mqtt.topicPrefix}
          />
        }
        sdr={
          <SDRPanel
            state={{
              freq: sdr.freq,
              mod: sdr.mod,
              gain: sdr.gain,
              squelch_db: sdr.squelch_db,
              status: sdr.status,
              signal_power: sdr.signal_power,
              ppm: sdr.ppm,
              recording: sdr.recording,
              squelch_open: sdr.squelch_open,
              autotune_status: sdr.autotune_status,
            }}
            transcriptions={sdr.transcriptions}
            connectionStatus={sdr.connectionStatus}
            onPublish={sdr.publish}
            audioWsUrl={config.sdr.audioWsUrl}
            onClearTranscriptions={sdr.clearTranscriptions}
          />
        }
        lapTimer={
          <LapTimerPanel
            state={{
              active: lapTimer.active,
              currentLapNumber: lapTimer.currentLapNumber,
              currentLapTime: lapTimer.currentLapTime,
              bestLapTime: lapTimer.bestLapTime,
              lastDelta: lapTimer.lastDelta,
              laps: lapTimer.laps,
            }}
            onReset={lapTimer.reset}
            onToggleActive={lapTimer.setActive}
            hasFinishLine={finishLine !== null}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        }
        dtc={
          <DTCPanel
            dtcs={dtcs}
            onClearDtcs={handleClearDtcs}
            isConnected={connectionStatus === "connected"}
          />
        }
        firmware={
          <FirmwarePanel
            devices={firmware.devices}
            serverUrl={config.server.url}
          />
        }
        alerts={
          <AlertPanel
            alerts={alerts}
            onAcknowledge={acknowledgeAlert}
            onClear={clearAlerts}
          />
        }
      />
      <AlertToast toasts={toasts} onDismiss={dismissToast} />
      {settingsOpen && (
        <SettingsPanel
          config={config}
          onSave={saveConfig}
          onReset={resetToDefaults}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </>
  );
}

function App() {
  const { config } = useConfig();

  return (
    <MqttProvider
      brokerUrl={config.mqtt.url}
      topicPrefix={config.mqtt.topicPrefix}
    >
      <AppContent />
    </MqttProvider>
  );
}

export default App;
