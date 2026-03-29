/** Pit window urgency state machine */
export type PitWindowStatus = "green" | "yellow" | "red";

/** Data confidence label for each calculation */
export type DataSource = "live" | "manual" | "extrapolated";

/** A single fuel reading (from live telemetry or manual entry) */
export interface FuelReading {
  /** Fuel level in gallons */
  gallons: number;
  /** When this reading was taken */
  timestamp: number;
  /** Where this reading came from */
  source: DataSource;
  /** Which lap this corresponds to (null if between laps) */
  lapNumber: number | null;
}

/** Fuel state computed from readings */
export interface FuelState {
  /** Current fuel level in gallons */
  currentLevel: number;
  /** Consumption rate in gallons per lap */
  consumptionPerLap: number;
  /** Estimated laps remaining on current fuel */
  lapsRemaining: number;
  /** Source of the current level data */
  source: DataSource;
  /** All fuel readings in this stint */
  readings: FuelReading[];
}

/** Tire/lap degradation model for a stint */
export interface DegradationModel {
  /** Slope of lap time regression (ms per lap — positive means getting slower) */
  slopeMs: number;
  /** R² of the regression (0-1, higher = more confident) */
  rSquared: number;
  /** Baseline lap time at stint start (intercept, ms) */
  baselineLapMs: number;
  /** Average TPS trend: positive means driver compensating (more throttle for same speed) */
  tpsTrend: number;
  /** Number of laps in the regression sample */
  sampleSize: number;
}

/** A completed or in-progress driver stint */
export interface Stint {
  /** Unique stint ID (for persistence) */
  id: string;
  /** Which stint in the session (1-indexed) */
  number: number;
  /** Driver ID (from drivers table) */
  driverId: number | null;
  /** Driver name (denormalized for display) */
  driverName: string | null;
  /** Lap numbers in this stint (e.g. [15, 16, 17, ...]) */
  laps: number[];
  /** Lap durations in this stint (parallel to laps array, ms) */
  lapDurations: number[];
  /** Start timestamp */
  startTime: number;
  /** End timestamp (null if in progress) */
  endTime: number | null;
  /** Fuel state at start of stint */
  startFuel: number;
  /** Fuel state at end of stint (null if in progress) */
  endFuel: number | null;
  /** Degradation model computed from this stint's laps */
  degradation: DegradationModel | null;
}

/** A detected or manually-recorded pit stop */
export interface PitStop {
  /** Unique ID */
  id: string;
  /** Pit-in timestamp */
  inTime: number;
  /** Pit-out timestamp (null if still in pits) */
  outTime: number | null;
  /** Duration in ms (null if still in pits) */
  durationMs: number | null;
  /** Fuel added during stop (gallons, null if unknown) */
  fuelAdded: number | null;
  /** Whether tires were changed */
  tiresChanged: boolean;
  /** Driver ID after pit stop (for driver changes) */
  nextDriverId: number | null;
}

/** Configuration for the strategy engine */
export interface StrategyConfig {
  /** Total race duration in ms */
  raceDurationMs: number;
  /** Race start timestamp */
  raceStartTime: number | null;
  /** Tank capacity in gallons */
  tankCapacityGal: number;
  /** Estimated pit stop cost in ms (stationary + pit lane transit) */
  pitCostMs: number;
  /** GPS speed threshold for pit detection (m/s) */
  pitSpeedThreshold: number;
  /** Duration speed must be below threshold to trigger pit detection (ms) */
  pitDetectDurationMs: number;
  /** MQTT topic suffix for fuel level (e.g. "FUEL_LEVEL") */
  fuelTopic: string;
  /** How many laps without a fuel update before falling back to manual (0 = never) */
  fuelStaleLaps: number;
}

/** Result of a single pit-window simulation scenario */
export interface SimResult {
  /** "Pit at this lap" scenario */
  pitAtLap: number;
  /** Projected total laps completed by race end */
  projectedTotalLaps: number;
  /** Fuel remaining at pit time (gallons) */
  fuelAtPit: number;
  /** Total time spent in pits for remainder of race (ms) */
  totalPitTimeMs: number;
  /** Whether fuel runs out before the pit lap */
  fuelShortfall: boolean;
}

/** Complete pit window analysis */
export interface PitWindowAnalysis {
  /** Current pit window status */
  status: PitWindowStatus;
  /** Optimal pit lap range [earliest, latest] */
  optimalWindow: [number, number] | null;
  /** Human-readable recommendation */
  recommendation: string;
  /** Time until optimal window opens (ms, null if already open or no data) */
  timeToWindowMs: number | null;
  /** All simulation results */
  simResults: SimResult[];
}

/** Full strategy state exposed by useStrategy hook */
export interface StrategyState {
  /** Strategy config */
  config: StrategyConfig;
  /** Current fuel state */
  fuel: FuelState;
  /** All stints (completed + current) */
  stints: Stint[];
  /** Current active stint (null if not in a stint) */
  currentStint: Stint | null;
  /** All pit stops */
  pitStops: PitStop[];
  /** Whether the car is currently detected as in the pits */
  inPits: boolean;
  /** Pit window analysis from simulation */
  pitWindow: PitWindowAnalysis;
  /** Race elapsed time (ms) */
  raceElapsedMs: number;
  /** Race remaining time (ms) */
  raceRemainingMs: number;
  /** Whether the strategy engine is active */
  active: boolean;
}
