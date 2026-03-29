/** GPS coordinate */
export interface GpsCoord {
  lat: number;
  lng: number;
}

/** Start/finish line defined by two GPS points */
export interface FinishLine {
  p1: GpsCoord;
  p2: GpsCoord;
}

/** GPS trace point recorded during a lap */
export interface LapGpsTracePoint {
  lat: number;
  lng: number;
  alt: number | null;
  speed: number | null;
  ts: number;
}

/** A completed lap */
export interface Lap {
  /** Lap number (1-indexed) */
  number: number;
  /** Lap duration in milliseconds */
  duration: number;
  /** Timestamp when lap started */
  startTime: number;
  /** Timestamp when lap ended */
  endTime: number;
  /** Delta from best lap in ms (positive = slower, negative = faster) */
  delta: number | null;
  /** GPS trace points recorded during this lap (if GPS was available) */
  gpsTrace?: LapGpsTracePoint[];
}

/** Lap timer state */
export interface LapTimerState {
  /** Whether the timer is actively tracking */
  active: boolean;
  /** Current lap number (0 = haven't crossed start yet) */
  currentLapNumber: number;
  /** Time elapsed on current lap in ms */
  currentLapTime: number;
  /** Best lap time in ms (null if no completed laps) */
  bestLapTime: number | null;
  /** Last completed lap's delta from best */
  lastDelta: number | null;
  /** All completed laps */
  laps: Lap[];
}
