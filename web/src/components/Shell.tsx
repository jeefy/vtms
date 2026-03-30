import type { ReactNode } from "react";
import { useRoute } from "../contexts/RouterContext";
import { Sidebar } from "./Sidebar";
import { LiveView } from "../views/LiveView";
import { RaceView } from "../views/RaceView";
import { SessionsView } from "../views/SessionsView";
import { EventsView } from "../views/EventsView";
import { SettingsView } from "../views/SettingsView";
import { PitBoardView } from "./PitBoardView";
import type { Lap } from "../types/lap";
import type { StrategyState } from "../types/strategy";
import type { AlertRule, FiredAlert } from "../types/alerts";
import type { useSession } from "../hooks/useSession";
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
  checklists?: ReactNode;
  /** RaceView pass-through props */
  dtc?: ReactNode;
  firmware?: ReactNode;
  alerts?: ReactNode;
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
  /** Session data for SessionsView */
  sessionHook: ReturnType<typeof useSession>;
  drivers: Driver[];
}

export function Shell({
  statusBar,
  camera,
  map,
  gauges,
  sdr,
  lapTimer,
  dtc,
  firmware,
  alerts,
  strategy,
  checklists,
  alertRules,
  onAlertRulesChange,
  connectionStatus,
  pitBoardLapTimer,
  pitBoardStrategy,
  pitBoardAlerts,
  sessionHook,
  drivers,
}: ShellProps) {
  const { route, navigate } = useRoute();

  // Pitboard route: full-screen, no sidebar
  if (route.view === "pitboard") {
    return (
      <PitBoardView
        lapTimer={pitBoardLapTimer}
        strategy={pitBoardStrategy}
        alerts={pitBoardAlerts}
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
            checklists={checklists}
          />
        );
      case "race":
        return (
          <RaceView
            strategy={strategy}
            alerts={alerts}
            dtc={dtc}
            firmware={firmware}
            alertRules={alertRules}
            onAlertRulesChange={onAlertRulesChange}
            connectionStatus={connectionStatus}
          />
        );
      case "sessions":
        return <SessionsView sessionHook={sessionHook} drivers={drivers} />;
      case "events":
        return <EventsView />;
      case "settings":
        return <SettingsView />;
      default:
        return (
          <LiveView
            statusBar={statusBar}
            camera={camera}
            map={map}
            gauges={gauges}
            sdr={sdr}
            lapTimer={lapTimer}
            checklists={checklists}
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
