export interface TelemetrySession {
  date: string;
  startTime: string;
  endTime: string;
  sampleCount: number;
}

export interface TelemetryRow {
  metric: string;
  value: unknown;
  ts: string | null;
  receivedAt: string;
}

export type PlaybackState = "idle" | "loading" | "ready" | "playing" | "paused";
