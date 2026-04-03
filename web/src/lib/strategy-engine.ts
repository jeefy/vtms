import type { FuelReading } from "../types/strategy";

export function computeFuelConsumptionRate(readings: FuelReading[]): number {
  const withLaps = readings
    .filter((r) => r.lapNumber !== null)
    .sort((a, b) => a.lapNumber! - b.lapNumber!);

  if (withLaps.length < 2) return 0;

  let totalConsumed = 0;
  let count = 0;
  for (let i = 1; i < withLaps.length; i++) {
    const delta = withLaps[i - 1].gallons - withLaps[i].gallons;
    if (delta > 0) {
      totalConsumed += delta;
      count++;
    }
  }

  return count > 0 ? totalConsumed / count : 0;
}

export function computeLapsRemaining(
  currentGallons: number,
  consumptionPerLap: number,
): number {
  if (currentGallons <= 0) return 0;
  if (consumptionPerLap <= 0) return Infinity;
  return Math.floor(currentGallons / consumptionPerLap);
}
