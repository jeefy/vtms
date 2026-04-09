import type { ReactNode } from "react";
import { useRoute } from "../contexts/RouterContext";
import { Sidebar } from "./Sidebar";
import { LiveView } from "../views/LiveView";
import { RaceView } from "../views/RaceView";
import { SessionsView } from "../views/SessionsView";
import { EventsView } from "../views/EventsView";
import { ChecklistsView } from "../views/ChecklistsView";
import { SettingsView } from "../views/SettingsView";
import { PitBoardView } from "./PitBoardView";
import type { Lap } from "../types/lap";
import type { StrategyState } from "../types/strategy";
import type { AlertRule, FiredAlert } from "../types/alerts";
import type { AppConfig } from "../types/config";
import type { useSession } from "../hooks/useSession";
import type { useEvents } from "../hooks/useEvents";
import type { Driver } from "../types/session";

interface ShellProps {
  /** StatusBar rendered element */
  statusBar: ReactNode;
  /** LiveView pass-through props */
  camera: ReactNode;
  map: ReactNode;
  gauges: ReactNode;
  sdr: ReactNode;
  lapTimer?: ReactNode;
  goProDump?: ReactNode;
  alertStrip?: ReactNode;
  alertDrawer?: ReactNode;
  /** RaceView pass-through props */
  dtc?: ReactNode;
  firmware?: ReactNode;
  strategy?: ReactNode;
  alertRules?: AlertRule[];
  onAlertRulesChange?: (rules: AlertRule[]) => void;
  connectionStatus?: string;
  /** PitBoard data */
  pitBoardLapTimer: {
    currentLapNumber: number;
    currentLapTime: number;
    laps: Lap[];
  };
  pitBoardStrategy: StrategyState;
  pitBoardAlerts: FiredAlert[];
  pitBoardSessionId: number | null;
  /** Session data for SessionsView */
  sessionHook: ReturnType<typeof useSession>;
  drivers: Driver[];
  /** Events data for EventsView */
  eventsHook: ReturnType<typeof useEvents>;
  activeEventId: number | null;
  /** Settings data for SettingsView */
  config: AppConfig;
  onSaveConfig: (config: AppConfig) => Promise<{ ok: boolean; error?: string }>;
  onResetConfig: () => Promise<{ ok: boolean; error?: string; config?: AppConfig }>;
  onCreateDriver: (name: string) => Promise<{ ok: boolean; error?: string }>;
  onDeleteDriver: (id: number) => Promise<{ ok: boolean; error?: string }>;
}

export function Shell({
  statusBar,
  camera,
  map,
  gauges,
  sdr,
  lapTimer,
  goProDump,
  alertStrip,
  alertDrawer,
  dtc,
  firmware,
  strategy,
  alertRules,
  onAlertRulesChange,
  connectionStatus,
  pitBoardLapTimer,
  pitBoardStrategy,
  pitBoardAlerts,
  pitBoardSessionId,
  sessionHook,
  drivers,
  eventsHook,
  activeEventId,
  config,
  onSaveConfig,
  onResetConfig,
  onCreateDriver,
  onDeleteDriver,
}: ShellProps) {
  const { route, navigate } = useRoute();

  // Pitboard route: full-screen, no sidebar
  if (route.view === "pitboard") {
    return (
      <PitBoardView
        lapTimer={pitBoardLapTimer}
        strategy={pitBoardStrategy}
        alerts={pitBoardAlerts}
        sessionId={pitBoardSessionId}
        onExit={() => navigate({ view: "race" })}
      />
    );
  }

  const renderView = () => {
    switch (route.view) {
      case "live":
        return (
          <LiveView
            statusBar={statusBar}
            camera={camera}
            map={map}
            gauges={gauges}
            sdr={sdr}
            lapTimer={lapTimer}
            goProDump={goProDump}
            alertStrip={alertStrip}
            alertDrawer={alertDrawer}
          />
        );
      case "race":
        return (
          <RaceView
            strategy={strategy}
            dtc={dtc}
            firmware={firmware}
            alertRules={alertRules}
            onAlertRulesChange={onAlertRulesChange}
            connectionStatus={connectionStatus}
            eventsHook={eventsHook}
            activeEventId={activeEventId}
          />
        );
      case "sessions":
        return <SessionsView sessionHook={sessionHook} drivers={drivers} />;
      case "events":
        return <EventsView eventsHook={eventsHook} />;
      case "checklists":
        return <ChecklistsView eventsHook={eventsHook} />;
      case "settings":
        return (
          <SettingsView
            config={config}
            onSave={onSaveConfig}
            onReset={onResetConfig}
            drivers={drivers}
            onCreateDriver={onCreateDriver}
            onDeleteDriver={onDeleteDriver}
          />
        );
      default:
        return (
          <LiveView
            statusBar={statusBar}
            camera={camera}
            map={map}
            gauges={gauges}
            sdr={sdr}
            lapTimer={lapTimer}
            goProDump={goProDump}
            alertStrip={alertStrip}
            alertDrawer={alertDrawer}
          />
        );
    }
  };

  return (
    <div className="shell">
      <div className="shell-sidebar">
        <Sidebar />
      </div>
      <div className="shell-content">
        {route.view !== "live" && (
          <div className="shell-header">{statusBar}</div>
        )}
        <div className="shell-view">{renderView()}</div>
      </div>
    </div>
  );
}
