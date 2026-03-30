import { useState, useEffect } from "react";
import "../styles/sessions.css";
import { useRoute } from "../contexts/RouterContext";
import { SessionPanel } from "../components/SessionPanel";
import { SessionModal } from "../components/SessionModal";
import { SessionCompare } from "../components/SessionCompare";
import { AnalysisView } from "../components/analysis/AnalysisView";
import type { useSession } from "../hooks/useSession";
import type { Driver, SessionComparison } from "../types/session";

interface SessionsViewProps {
  sessionHook: ReturnType<typeof useSession>;
  drivers: Driver[];
}

export function SessionsView({ sessionHook, drivers }: SessionsViewProps) {
  const { route } = useRoute();

  // Local UI state — previously managed in App.tsx
  const [analysisSessionId, setAnalysisSessionId] = useState<number | null>(null);
  const [comparison, setComparison] = useState<SessionComparison | null>(null);
  const [sessionModalOpen, setSessionModalOpen] = useState(false);

  // Deep link: auto-open analysis when route includes sessionId
  useEffect(() => {
    if (route.view === "sessions" && "sessionId" in route) {
      setAnalysisSessionId(route.sessionId);
    }
  }, [route]);

  const handleCompare = async (idA: number, idB: number) => {
    const result = await sessionHook.compareSession(idA, idB);
    if (result.ok && result.comparison) {
      setComparison(result.comparison);
    }
  };

  return (
    <div className="sessions-view">
      <div className="sessions-view__header">
        <h2>Sessions</h2>
      </div>

      <SessionPanel
        sessions={sessionHook.sessions}
        activeSession={sessionHook.activeSession}
        onNewSession={() => setSessionModalOpen(true)}
        onEndSession={sessionHook.endSession}
        onDeleteSession={sessionHook.deleteSession}
        onCompare={handleCompare}
        onFetchDetail={sessionHook.fetchSessionDetail}
        onSaveSetup={sessionHook.saveSetup}
        onViewReport={(id) => setAnalysisSessionId(id)}
      />

      {analysisSessionId !== null && (
        <div className="sessions-view__analysis">
          <AnalysisView
            sessionId={analysisSessionId}
            onClose={() => setAnalysisSessionId(null)}
          />
        </div>
      )}

      {sessionModalOpen && (
        <SessionModal
          drivers={drivers}
          sessions={sessionHook.sessions}
          onSave={sessionHook.createSession}
          onClose={() => setSessionModalOpen(false)}
        />
      )}

      {comparison && (
        <SessionCompare
          comparison={comparison}
          onClose={() => setComparison(null)}
        />
      )}
    </div>
  );
}
