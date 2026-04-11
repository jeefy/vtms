/** Data confidence label for each calculation */
export type DataSource = "live" | "manual" | "extrapolated";

/** A single fuel reading (from live telemetry) */
export interface FuelReading {
  gallons: number;
  timestamp: number;
  source: DataSource;
  lapNumber: number | null;
}

/** Fuel state computed from readings */
export interface FuelState {
  currentLevel: number;
  consumptionPerLap: number;
  lapsRemaining: number;
  source: DataSource;
  readings: FuelReading[];
}

/** Configuration for the strategy engine */
export interface StrategyConfig {
  fuelTopic: string;
  fuelStaleLaps: number;
}

/** A refuel event detected by the server */
export interface RefuelEvent {
  id: number;
  session_id: number;
  detected_at: string;
  fuel_start: number;
  fuel_end: number;
  created_at: string;
}

/** Full strategy state exposed by useStrategy hook */
export interface StrategyState {
  config: StrategyConfig;
  fuel: FuelState;
  active: boolean;
}
