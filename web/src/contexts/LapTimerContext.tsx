import {
  createContext,
  useContext,
  type ReactNode,
} from "react";
import { useLapTimer } from "../hooks/useLapTimer";
import { useTelemetryContext } from "./TelemetryContext";
import type { Lap, FinishLine } from "../types/lap";

interface LapTimerContextValue {
  active: boolean;
  currentLapNumber: number;
  currentLapTime: number;
  bestLapTime: number | null;
  lastDelta: number | null;
  laps: Lap[];
  reset: () => void;
  setActive: (active: boolean) => void;
}

const LapTimerContext = createContext<LapTimerContextValue | null>(null);

export function LapTimerProvider({
  finishLine,
  onLapComplete,
  children,
}: {
  finishLine: FinishLine | null;
  onLapComplete?: (lap: Lap) => void;
  children: ReactNode;
}) {
  const { gps } = useTelemetryContext();
  const lapTimer = useLapTimer(gps, finishLine, onLapComplete);
  return (
    <LapTimerContext.Provider value={lapTimer}>
      {children}
    </LapTimerContext.Provider>
  );
}

export function useLapTimerContext(): LapTimerContextValue {
  const ctx = useContext(LapTimerContext);
  if (!ctx) {
    throw new Error(
      "useLapTimerContext must be used within a LapTimerProvider",
    );
  }
  return ctx;
}
