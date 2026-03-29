import type { PersistedLap } from "./session";

/** Full report payload from GET /api/sessions/:id/report */
export interface SessionReport {
  session: {
    id: number;
    label: string;
    session_date: string;
    driver_name: string | null;
  };
  laps: PersistedLap[];
  channels: string[];
  samples: Record<string, { timestamps: number[]; values: number[] }>;
  sectors: Record<number, SectorTime[]>;
  stats: {
    lapCount: number;
    bestMs: number | null;
    avgMs: number | null;
    medianMs: number | null;
    stddevMs: number | null;
  };
}

/** A single sector time for a lap */
export interface SectorTime {
  sector_num: number;
  start_ms: number;
  end_ms: number;
  duration_ms: number;
}

/** Cross-session trend entry from GET /api/sessions/trends */
export interface TrendEntry {
  id: number;
  label: string;
  session_date: string;
  driver_name: string | null;
  best_ms: number | null;
  avg_ms: number | null;
  lap_count: number;
  stddev_ms: number | null;
}

/** A single telemetry sample to be POSTed */
export interface SamplePoint {
  timestampMs: number;
  channel: string;
  value: number;
  lapId?: number | null;
}
