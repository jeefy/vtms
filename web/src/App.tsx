import { useState, useCallback } from "react";
import { Layout } from "./components/Layout";
import { StatusBar } from "./components/StatusBar";
import { MapView } from "./components/MapView";
import { GaugePanel } from "./components/GaugePanel";
import { GoProView } from "./components/GoProView";
import { SDRPanel } from "./components/SDRPanel";
import { SettingsPanel } from "./components/SettingsPanel";
import { LapTimerPanel } from "./components/LapTimerPanel";
import { PlaybackPanel } from "./components/PlaybackPanel";
import { DTCPanel } from "./components/DTCPanel";
import { FirmwarePanel } from "./components/FirmwarePanel";
import { MqttProvider } from "./contexts/MqttContext";
import { useTelemetry } from "./hooks/useTelemetry";
import { useGoPro } from "./hooks/useGoPro";
import { useSDR } from "./hooks/useSDR";
import { useConfig } from "./hooks/useConfig";
import { useLapTimer } from "./hooks/useLapTimer";
import { usePlayback } from "./hooks/usePlayback";
import { useFirmware } from "./hooks/useFirmware";
import "./App.css";

function AppContent() {
  const { config, saveConfig, resetToDefaults } = useConfig();
  const [settingsOpen, setSettingsOpen] = useState(false);

  const { metrics, gps, trail, dtcs, connectionStatus, publish } =
    useTelemetry(config.mqtt.topicPrefix, config.calibration);
  const gopro = useGoPro(config.gopro.apiUrl);
  const sdr = useSDR(config.mqtt.topicPrefix);

  // Lap timer — driven by live GPS + optional finish line from config
  const finishLine = config.finishLine ?? null;
  const lapTimer = useLapTimer(gps, finishLine);

  // Historical playback — backed by the VTMS server API
  const playback = usePlayback(config.server.url);

  // Firmware status — tracks device firmware hashes via MQTT
  const firmware = useFirmware(config.mqtt.topicPrefix);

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
          />
        }
        playback={
          <PlaybackPanel
            sessions={playback.sessions}
            state={playback.state}
            error={playback.error}
            position={playback.position}
            currentTime={playback.currentTime}
            onLoadSessions={playback.loadSessions}
            onSelectSession={playback.loadSession}
            onPlay={playback.play}
            onPause={playback.pause}
            onStop={playback.stop}
            onSeek={playback.seek}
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
