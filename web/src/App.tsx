import { useState } from "react";
import { Layout } from "./components/Layout";
import { StatusBar } from "./components/StatusBar";
import { MapView } from "./components/MapView";
import { GaugePanel } from "./components/GaugePanel";
import { GoProView } from "./components/GoProView";
import { SDRPanel } from "./components/SDRPanel";
import { SettingsPanel } from "./components/SettingsPanel";
import { MqttProvider } from "./contexts/MqttContext";
import { useTelemetry } from "./hooks/useTelemetry";
import { useGoPro } from "./hooks/useGoPro";
import { useSDR } from "./hooks/useSDR";
import { useConfig } from "./hooks/useConfig";
import "./App.css";

function AppContent() {
  const { config, saveConfig, resetToDefaults } = useConfig();
  const [settingsOpen, setSettingsOpen] = useState(false);

  const { metrics, gps, trail, dtcs, connectionStatus } = useTelemetry(config.mqtt.topicPrefix);
  const gopro = useGoPro(config.gopro.apiUrl);
  const sdr = useSDR(config.mqtt.topicPrefix);

  const hasGpsFix = gps.latitude !== null && gps.longitude !== null;

  return (
    <>
      <Layout
        statusBar={
          <StatusBar
            connectionStatus={connectionStatus}
            hasGpsFix={hasGpsFix}
            dtcs={dtcs}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        }
        gopro={
          <GoProView
            streamWsUrl={config.gopro.streamWsUrl}
            connectionStatus={gopro.connectionStatus}
            isRecording={gopro.isRecording}
            activePreset={gopro.activePreset}
            batteryPercent={gopro.batteryPercent}
            remainingStorageGB={gopro.remainingStorageGB}
            onToggleRecord={gopro.toggleRecord}
            onSetPreset={gopro.setPreset}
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
            }}
            transcriptions={sdr.transcriptions}
            connectionStatus={sdr.connectionStatus}
            onPublish={sdr.publish}
            audioWsUrl={config.sdr.audioWsUrl}
          />
        }
      />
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
