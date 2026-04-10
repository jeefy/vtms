import { useCallback, useEffect, useState } from "react";
import { StatusBar } from "./components/StatusBar";
import { Shell } from "./components/Shell";
import { MapView } from "./components/MapView";
import { GaugePanel } from "./components/GaugePanel";
import { CameraView } from "./components/CameraView";
import { SDRPanel } from "./components/SDRPanel";
import { LapTimerPanel } from "./components/LapTimerPanel";
import { DTCPanel } from "./components/DTCPanel";
import { FirmwarePanel } from "./components/FirmwarePanel";
import { AlertToast } from "./components/AlertToast";
import { AlertStrip } from "./components/AlertStrip";
import { AlertDrawer } from "./components/AlertDrawer";
import { StrategyPanel } from "./components/StrategyPanel";
import { MqttProvider } from "./contexts/MqttContext";
import { useActiveEvent, ActiveEventProvider } from "./contexts/ActiveEventContext";
import { RouterProvider, useRoute } from "./contexts/RouterContext";
import { TelemetryProvider, useTelemetryContext } from "./contexts/TelemetryContext";
import { LapTimerProvider, useLapTimerContext } from "./contexts/LapTimerContext";
import { AlertProvider, useAlertContext } from "./contexts/AlertContext";
import { useCamera } from "./hooks/useCamera";
import { useSDR } from "./hooks/useSDR";
import { useGoProDump } from "./hooks/useGoProDump";
import { GoProDumpPanel } from "./components/GoProDumpPanel";
import { useConfig } from "./hooks/useConfig";
import { useFirmware } from "./hooks/useFirmware";
import { useDrivers } from "./hooks/useDrivers";
import { useSession } from "./hooks/useSession";
import { useTelemetrySampler } from "./hooks/useTelemetrySampler";
import { useStrategy } from "./hooks/useStrategy";
import { useEvents } from "./hooks/useEvents";
import type { Lap } from "./types/lap";
import type { EventDetail } from "./types/event";
import "./styles/global.css";
import "./styles/components.css";

/**
 * Inner content that consumes telemetry, lap timer, and alert contexts.
 * This component owns the remaining view-specific hooks (camera, SDR,
 * firmware, strategy, session, drivers) and threads them to Shell.
 */
function AppContent({ eventsHook }: { eventsHook: ReturnType<typeof useEvents> }) {
  const { config, loading, saveConfig, resetToDefaults } = useConfig();

  const { activeEventId, setActiveEventId } = useActiveEvent();

  // ── Pull shared state from contexts ──────────────────────────
  const { metrics, gps, trail, dtcs, connectionStatus, publish } =
    useTelemetryContext();
  const lapTimer = useLapTimerContext();
  const { alerts, toasts, acknowledgeAlert, dismissToast, clearAlerts } =
    useAlertContext();

  const { route } = useRoute();
  const [alertDrawerOpen, setAlertDrawerOpen] = useState(false);
  const [activeEventDetail, setActiveEventDetail] = useState<EventDetail | null>(null);

  const unacknowledgedCount = alerts.filter((a) => !a.acknowledged).length;
  const toggleAlertDrawer = useCallback(
    () => setAlertDrawerOpen((prev) => !prev),
    [],
  );

  // ── View-specific hooks ──────────────────────────────────────
  const camera = useCamera(
    loading || config.camera.mode !== "webrtc" ? "" : config.camera.whepUrl,
  );
  const sdr = useSDR(config.mqtt.topicPrefix);
  const goProDump = useGoProDump(config.mqtt.topicPrefix);
  const drivers = useDrivers();
  const session = useSession();
  const firmware = useFirmware(config.mqtt.topicPrefix);

  // Telemetry sampler — samples live metrics during active sessions
  const sampleChannels = config.analysis?.sampleChannels ?? [
    "RPM", "SPEED", "COOLANT_TEMP", "OIL_TEMP", "OIL_PRESS", "VOLTAGE", "TPS",
  ];
  useTelemetrySampler(
    metrics,
    session.activeSession?.id ?? null,
    null,
    sampleChannels,
  );

  // Strategy engine — fuel tracking, pit detection, pit window simulation
  const strategy = useStrategy(
    metrics,
    lapTimer.laps,
  );

  const hasGpsFix = gps.latitude !== null && gps.longitude !== null;

  useEffect(() => {
    let cancelled = false;

    if (activeEventId === null) {
      setActiveEventDetail(null);
      return;
    }

    eventsHook.fetchEventDetail(activeEventId).then((result) => {
      if (cancelled) return;
      if (result.ok) {
        setActiveEventDetail(result.detail);
      } else {
        setActiveEventDetail(null);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [activeEventId, eventsHook.fetchEventDetail]);

  const activeEventScheduleHint = (() => {
    if (!activeEventDetail) return null;

    const eventStart = new Date(`${activeEventDetail.start_date}T00:00:00`);
    const now = new Date();
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    const dayOffset = Math.floor((today.getTime() - eventStart.getTime()) / 86400000);

    const blocks = activeEventDetail.schedule
      .filter((block) => block.day_offset === dayOffset)
      .sort((a, b) => {
        if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
        return a.start_time.localeCompare(b.start_time);
      });

    if (blocks.length === 0) return null;

    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    const parseMinutes = (time: string) => {
      const [hours, minutes] = time.split(":").map(Number);
      return (Number.isFinite(hours) ? hours : 0) * 60 + (Number.isFinite(minutes) ? minutes : 0);
    };

    const current = blocks.find((block) => {
      const start = parseMinutes(block.start_time);
      const end = parseMinutes(block.end_time);
      return currentMinutes >= start && currentMinutes <= end;
    });

    const next = blocks.find((block) => parseMinutes(block.start_time) > currentMinutes);
    const chosen = current ?? next ?? blocks[blocks.length - 1];

    return {
      label: chosen.label,
      startTime: chosen.start_time,
      endTime: chosen.end_time,
    };
  })();

  const handleClearDtcs = useCallback(() => {
    publish(`${config.mqtt.topicPrefix}DTC/clear`, "1");
  }, [publish, config.mqtt.topicPrefix]);

  const statusBarElement = (
    <StatusBar
      connectionStatus={connectionStatus}
      hasGpsFix={hasGpsFix}
      dtcs={dtcs}
      sdrStatus={sdr.status}
      events={eventsHook.events}
      activeEventId={activeEventId}
      onSetActiveEvent={setActiveEventId}
      activeEventScheduleHint={activeEventScheduleHint}
      alertCount={unacknowledgedCount}
      onToggleAlertDrawer={toggleAlertDrawer}
    />
  );

  return (
    <>
      <Shell
        statusBar={statusBarElement}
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
              audio_source: sdr.audio_source,
            }}
            transcriptions={sdr.transcriptions}
            connectionStatus={sdr.connectionStatus}
            onPublish={sdr.publish}
            audioWsUrl={config.sdr.audioWsUrl}
            serverUrl={config.server.url}
            onClearTranscriptions={sdr.clearTranscriptions}
            scanStatus={sdr.scanStatus}
            scanProgress={sdr.scanProgress}
            scanResults={sdr.scanResults}
            onStartScan={sdr.startScan}
            onCancelScan={sdr.cancelScan}
          />
        }
        goProDump={<GoProDumpPanel state={goProDump} />}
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
            hasFinishLine={config.finishLine !== null && config.finishLine !== undefined}
            onOpenSettings={() => {
              window.location.hash = "#/settings/finishLine";
            }}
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
        strategy={
          <StrategyPanel
            state={strategy}
            onStart={strategy.start}
            onReset={strategy.reset}
          />
        }
        alertStrip={
          <AlertStrip
            toasts={toasts}
            onDismiss={dismissToast}
            onOpenDrawer={() => setAlertDrawerOpen(true)}
          />
        }
        alertDrawer={
          <AlertDrawer
            open={alertDrawerOpen}
            alerts={alerts}
            onAcknowledge={acknowledgeAlert}
            onClear={clearAlerts}
            onClose={() => setAlertDrawerOpen(false)}
          />
        }
        alertRules={config.alerts ?? []}
        onAlertRulesChange={(alerts) => {
          saveConfig({ ...config, alerts });
        }}
        connectionStatus={connectionStatus}
        pitBoardLapTimer={{
          currentLapNumber: lapTimer.currentLapNumber,
          currentLapTime: lapTimer.currentLapTime,
          laps: lapTimer.laps,
        }}
        pitBoardStrategy={strategy}
        pitBoardAlerts={alerts}
        pitBoardSessionId={session.activeSession?.id ?? null}
        sessionHook={session}
        drivers={drivers.drivers}
        eventsHook={eventsHook}
        activeEventId={activeEventId}
        config={config}
        onSaveConfig={saveConfig}
        onResetConfig={resetToDefaults}
        onCreateDriver={drivers.createDriver}
        onDeleteDriver={drivers.deleteDriver}
      />
      {route.view !== "live" && (
        <AlertToast toasts={toasts} onDismiss={dismissToast} />
      )}
    </>
  );
}

/**
 * Sets up contexts (telemetry, lap timer, alerts) and renders AppContent.
 * The session hook is needed here so the lap-complete callback can persist laps.
 */
function AppProviders() {
  const { config } = useConfig();
  const eventsHook = useEvents();
  const session = useSession();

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

  return (
    <ActiveEventProvider>
      <RouterProvider>
        <TelemetryProvider
          topicPrefix={config.mqtt.topicPrefix}
          calibration={config.calibration}
        >
          <LapTimerProvider
            finishLine={finishLine}
            onLapComplete={handleLapComplete}
          >
            <AlertProvider
              rules={config.alerts ?? []}
              topicPrefix={config.mqtt.topicPrefix}
            >
              <AppContent eventsHook={eventsHook} />
            </AlertProvider>
          </LapTimerProvider>
        </TelemetryProvider>
      </RouterProvider>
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
      <AppProviders />
    </MqttProvider>
  );
}

export default App;
