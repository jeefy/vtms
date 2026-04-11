import { useState, useRef, useCallback, useEffect } from "react";
import type { TelemetryValue } from "../types/telemetry";
import type { Lap } from "../types/lap";
import type {
  StrategyConfig,
  StrategyState,
  FuelState,
  FuelReading,
  DataSource,
} from "../types/strategy";
import {
  computeFuelConsumptionRate,
  computeLapsRemaining,
} from "../lib/strategy-engine";

const DEFAULT_CONFIG: StrategyConfig = {
  fuelTopic: "FUEL_LEVEL",
  fuelStaleLaps: 3,
};

export function useStrategy(
  metrics: Map<string, TelemetryValue>,
  laps: Lap[],
) {
  const [config, setConfig] = useState<StrategyConfig>(DEFAULT_CONFIG);
  const [active, setActive] = useState(false);
  const [fuelReadings, setFuelReadings] = useState<FuelReading[]>([]);

  const lastFuelLapRef = useRef(0);

  useEffect(() => {
    if (!active) return;
    const fuelTv = metrics.get(config.fuelTopic);
    if (!fuelTv || isNaN(fuelTv.value)) return;

    const currentLap = laps.length > 0 ? laps[laps.length - 1].number : null;
    if (currentLap !== null && currentLap !== lastFuelLapRef.current) {
      lastFuelLapRef.current = currentLap;
      const reading: FuelReading = {
        gallons: fuelTv.value,
        timestamp: Date.now(),
        source: "live",
        lapNumber: currentLap,
      };
      setFuelReadings((prev) => [...prev, reading]);
    }
  }, [active, metrics, laps, config.fuelTopic]);

  const start = useCallback(() => {
    setActive(true);
    setFuelReadings([]);
    lastFuelLapRef.current = 0;
  }, []);

  const reset = useCallback(() => {
    setActive(false);
    setFuelReadings([]);
    lastFuelLapRef.current = 0;
  }, []);

  const updateConfig = useCallback((patch: Partial<StrategyConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const consumptionRate = computeFuelConsumptionRate(fuelReadings);
  const latestFuelReading = fuelReadings.length > 0 ? fuelReadings[fuelReadings.length - 1] : null;
  const currentFuelLevel = latestFuelReading?.gallons ?? 0;
  const fuelSource: DataSource = latestFuelReading?.source ?? "live";

  const fuel: FuelState = {
    currentLevel: currentFuelLevel,
    consumptionPerLap: consumptionRate,
    lapsRemaining: computeLapsRemaining(currentFuelLevel, consumptionRate),
    source: fuelSource,
    readings: fuelReadings,
  };

  const state: StrategyState = {
    config,
    fuel,
    active,
  };

  return {
    ...state,
    start,
    reset,
    updateConfig,
    setActive,
  };
}
