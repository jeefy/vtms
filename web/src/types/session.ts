export interface Driver {
  id: number;
  name: string;
  created_at: string;
}

export interface Session {
  id: number;
  label: string;
  driver_id: number | null;
  driver_name: string | null;
  session_date: string;
  started_at: string | null;
  ended_at: string | null;
  notes: string | null;
  created_at: string;
  lap_count: number;
  best_ms: number | null;
}

export interface SetupEntry {
  id?: number;
  session_id?: number;
  category: string;
  parameter: string;
  value: string;
  unit: string | null;
  sort_order: number;
}

export interface SessionDetail extends Session {
  setup_entries: SetupEntry[];
  laps: PersistedLap[];
}

export interface PersistedLap {
  id: number;
  session_id: number;
  lap_number: number;
  duration_ms: number;
  start_time: string;
  end_time: string;
  delta_ms: number | null;
  gps_trace: GpsTracePoint[] | null;
}

export interface GpsTracePoint {
  lat: number;
  lng: number;
  alt: number | null;
  speed: number | null;
  ts: number;
}

export interface SessionComparison {
  setupDiff: SetupDiffEntry[];
  statsA: LapStats;
  statsB: LapStats;
  driverMismatch: boolean;
}

export interface SetupDiffEntry {
  category: string;
  parameter: string;
  valueA: string | null;
  valueB: string | null;
  unitA: string | null;
  unitB: string | null;
}

export interface LapStats {
  sessionId: number;
  sessionLabel: string;
  driverName: string | null;
  lapCount: number;
  bestMs: number | null;
  avgMs: number | null;
  medianMs: number | null;
  stddevMs: number | null;
}
