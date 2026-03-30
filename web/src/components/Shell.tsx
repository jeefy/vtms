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
import type { FiredAlert } from "../types/alerts";

interface ShellProps {
  /** StatusBar rendered element */
  statusBar: ReactNode;
  /** LiveView pass-through props */
  camera: ReactNode;
  map: ReactNode;
  gauges: ReactNode;
  sdr: ReactNode;
  lapTimer?: ReactNode;
  dtc?: ReactNode;
  firmware?: ReactNode;
  alerts?: ReactNode;
  sessions?: ReactNode;
  strategy?: ReactNode;
  checklists?: ReactNode;
  /** PitBoard data */
  pitBoardLapTimer: {
    currentLapNumber: number;
    currentLapTime: number;
    laps: Lap[];
  };
  pitBoardStrategy: StrategyState;
  pitBoardAlerts: FiredAlert[];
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
  sessions,
  strategy,
  checklists,
  pitBoardLapTimer,
  pitBoardStrategy,
  pitBoardAlerts,
}: ShellProps) {
  const { route, navigate } = useRoute();

  // Pitboard route: full-screen, no sidebar
  if (route.view === "pitboard") {
    return (
      <PitBoardView
        lapTimer={pitBoardLapTimer}
        strategy={pitBoardStrategy}
        alerts={pitBoardAlerts}
        onExit={() => navigate({ view: "live" })}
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
            dtc={dtc}
            firmware={firmware}
            alerts={alerts}
            sessions={sessions}
            strategy={strategy}
            checklists={checklists}
          />
        );
      case "race":
        return <RaceView />;
      case "sessions":
        return <SessionsView />;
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
            dtc={dtc}
            firmware={firmware}
            alerts={alerts}
            sessions={sessions}
            strategy={strategy}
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
