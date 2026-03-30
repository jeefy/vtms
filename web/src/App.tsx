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
import { SessionPanel } from "./components/SessionPanel";
import { SessionModal } from "./components/SessionModal";
import { SessionCompare } from "./components/SessionCompare";
import { AnalysisView } from "./components/analysis/AnalysisView";
import { StrategyPanel } from "./components/StrategyPanel";
import { PitBoardView } from "./components/PitBoardView";
import { EventDetail } from "./components/events/EventDetail";
import { EventListPanel } from "./components/events/EventListPanel";
import { EventModal } from "./components/events/EventModal";
import { ChecklistsPanel } from "./components/ChecklistsPanel";
import { MqttProvider } from "./contexts/MqttContext";
import { useActiveEvent } from "./contexts/ActiveEventContext";
import { ActiveEventProvider } from "./contexts/ActiveEventContext";
import { useTelemetry } from "./hooks/useTelemetry";
import { useCamera } from "./hooks/useCamera";
import { useSDR } from "./hooks/useSDR";
import { useConfig } from "./hooks/useConfig";
import { useLapTimer } from "./hooks/useLapTimer";
import { useFirmware } from "./hooks/useFirmware";
import { useAlerts } from "./hooks/useAlerts";
import { useDrivers } from "./hooks/useDrivers";
import { useSession } from "./hooks/useSession";
import { useTelemetrySampler } from "./hooks/useTelemetrySampler";
import { useStrategy } from "./hooks/useStrategy";
import { useEvents } from "./hooks/useEvents";
import type { Lap } from "./types/lap";
import type { SessionComparison } from "./types/session";
import "./App.css";

function AppContent({ eventsHook }: { eventsHook: ReturnType<typeof useEvents> }) {
  const { config, loading, saveConfig, resetToDefaults } = useConfig();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sessionModalOpen, setSessionModalOpen] = useState(false);
  const [comparison, setComparison] = useState<SessionComparison | null>(null);
  const [analysisSessionId, setAnalysisSessionId] = useState<number | null>(null);
  const [pitBoardMode, setPitBoardMode] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("pitboard") === "1";
  });
  const [eventViewId, setEventViewId] = useState<number | null>(null);
  const [eventListOpen, setEventListOpen] = useState(false);
  const [eventModalOpen, setEventModalOpen] = useState(false);

  const { activeEvent, setActiveEvent } = useActiveEvent();

  const { metrics, gps, trail, dtcs, connectionStatus, publish } =
    useTelemetry(config.mqtt.topicPrefix, config.calibration);
  // Don't attempt WHEP connection until server config has loaded;
  // the default config has localhost URLs that will fail from remote browsers.
  // Also skip WHEP entirely in MJPEG mode.
  const camera = useCamera(
    loading || config.camera.mode !== "webrtc" ? "" : config.camera.whepUrl
  );
  const sdr = useSDR(config.mqtt.topicPrefix);

  // Drivers and sessions
  const drivers = useDrivers();
  const session = useSession();

  // Lap timer — driven by live GPS + optional finish line from config
  // On lap completion, persist to the active session if one exists
  const finishLine = config.finishLine ?? null;
  const handleLapComplete = useCallback(
    (lap: Lap) => {
      if (!session.activeSession) return;
      session.persistLap(session.activeSession.id, {
        lapNumber: lap.number,
        durationMs: lap.duration,
        startTime: new Date(lap.startTime).toISOString(),
        endTime: new Date(lap.endTime).toISOString(),
        deltaMs: lap.delta,
        gpsTrace: lap.gpsTrace ?? null,
      });
    },
    [session],
  );
  const lapTimer = useLapTimer(gps, finishLine, handleLapComplete);

  // Firmware status — tracks device firmware hashes via MQTT
  const firmware = useFirmware(config.mqtt.topicPrefix);

  // Alert engine — evaluates rules against live telemetry
  const { alerts, toasts, acknowledgeAlert, dismissToast, clearAlerts } =
    useAlerts(config.alerts ?? [], metrics, publish, config.mqtt.topicPrefix);

  // Telemetry sampler — samples live metrics during active sessions
  const sampleChannels = config.analysis?.sampleChannels ?? [
    "RPM", "SPEED", "COOLANT_TEMP", "OIL_TEMP", "OIL_PRESS", "VOLTAGE", "TPS",
  ];
  useTelemetrySampler(
    metrics,
    session.activeSession?.id ?? null,
    null, // lap ID linking TBD — requires lap persistence to return IDs
    sampleChannels,
  );

  // Strategy engine — fuel tracking, pit detection, pit window simulation
  const strategy = useStrategy(
    metrics,
    gps,
    lapTimer.laps,
    session.activeSession?.id ?? null,
    session.activeSession?.driver_id ?? null,
    session.activeSession?.driver_name ?? null,
  );

  const hasGpsFix = gps.latitude !== null && gps.longitude !== null;

  // DTC clear: publish a command on the MQTT clear topic
  const handleClearDtcs = useCallback(() => {
    publish(`${config.mqtt.topicPrefix}DTC/clear`, "1");
  }, [publish, config.mqtt.topicPrefix]);

  const handleCompare = useCallback(
    async (idA: number, idB: number) => {
      const result = await session.compareSession(idA, idB);
      if (result.ok) {
        setComparison(result.comparison);
      }
    },
    [session],
  );

  // If viewing an event, show full-page EventDetail instead of main layout
  if (eventViewId !== null) {
    return (
      <>
        <EventDetail eventId={eventViewId} onClose={() => setEventViewId(null)} />
        <AlertToast toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  // If viewing analysis, show full-page AnalysisView instead of main layout
  if (analysisSessionId !== null) {
    return (
      <>
        <AnalysisView
          sessionId={analysisSessionId}
          onClose={() => setAnalysisSessionId(null)}
        />
        <AlertToast toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  // If viewing pit board, show full-viewport PitBoardView
  if (pitBoardMode) {
    return (
      <>
        <PitBoardView
          lapTimer={{
            currentLapNumber: lapTimer.currentLapNumber,
            currentLapTime: lapTimer.currentLapTime,
            laps: lapTimer.laps,
          }}
          strategy={strategy}
          alerts={alerts}
          onExit={() => setPitBoardMode(false)}
        />
        <AlertToast toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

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
            onPitBoard={() => setPitBoardMode(true)}
            onEvents={() => setEventListOpen(!eventListOpen)}
            events={eventsHook.events}
            activeEventId={activeEvent?.id ?? null}
            onSetActiveEvent={(id) => {
              const event = id !== null ? eventsHook.events.find((e) => e.id === id) ?? null : null;
              setActiveEvent(event);
            }}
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
        sessions={
          <SessionPanel
            sessions={session.sessions}
            activeSession={session.activeSession}
            onNewSession={() => setSessionModalOpen(true)}
            onEndSession={session.endSession}
            onDeleteSession={session.deleteSession}
            onCompare={handleCompare}
            onFetchDetail={session.fetchSessionDetail}
            onSaveSetup={session.saveSetup}
            onViewReport={(id) => setAnalysisSessionId(id)}
          />
        }
        strategy={
          <StrategyPanel
            state={strategy}
            onStartRace={strategy.startRace}
            onReset={strategy.reset}
            onAddFuel={strategy.addManualFuel}
            onUpdateConfig={strategy.updateConfig}
          />
        }
        events={
          eventListOpen ? (
            <EventListPanel
              events={eventsHook.events}
              onNewEvent={() => setEventModalOpen(true)}
              onSelectEvent={(id) => {
                setEventViewId(id);
                setEventListOpen(false);
              }}
            />
          ) : undefined
        }
        checklists={<ChecklistsPanel />}
      />
      <AlertToast toasts={toasts} onDismiss={dismissToast} />
      {settingsOpen && (
        <SettingsPanel
          config={config}
          onSave={saveConfig}
          onReset={resetToDefaults}
          onClose={() => setSettingsOpen(false)}
          drivers={drivers.drivers}
          onCreateDriver={drivers.createDriver}
          onDeleteDriver={drivers.deleteDriver}
        />
      )}
      {sessionModalOpen && (
        <SessionModal
          drivers={drivers.drivers}
          sessions={session.sessions}
          onSave={session.createSession}
          onClose={() => setSessionModalOpen(false)}
        />
      )}
      {eventModalOpen && (
        <EventModal
          onSave={async (data) => {
            const result = await eventsHook.createEvent(data);
            return result;
          }}
          onClose={() => setEventModalOpen(false)}
        />
      )}
      {comparison && (
        <SessionCompare
          comparison={comparison}
          onClose={() => setComparison(null)}
        />
      )}
    </>
  );
}

function AppShell() {
  const eventsHook = useEvents();
  return (
    <ActiveEventProvider events={eventsHook.events}>
      <AppContent eventsHook={eventsHook} />
    </ActiveEventProvider>
  );
}

function App() {
  const { config } = useConfig();

  return (
    <MqttProvider
      brokerUrl={config.mqtt.url}
      topicPrefix={config.mqtt.topicPrefix}
    >
      <AppShell />
    </MqttProvider>
  );
}

export default App;
