import { useState, useRef, useEffect, useCallback } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import type { PersistedLap } from "../../types/session";

/** Predefined colors for series */
const SERIES_COLORS = [
  "#2196F3", "#FF9800", "#4CAF50", "#E91E63", "#9C27B0",
  "#00BCD4", "#FF5722", "#8BC34A", "#3F51B5", "#FFC107",
];

interface TelemetryTabProps {
  channels: string[];
  samples: Record<string, { timestamps: number[]; values: number[] }>;
  laps: PersistedLap[];
}

export function TelemetryTab({ channels, samples, laps }: TelemetryTabProps) {
  const [selectedChannels, setSelectedChannels] = useState<string[]>(
    () => channels.slice(0, 2),
  );
  const [selectedLaps, setSelectedLaps] = useState<Set<number>>(
    () => new Set(laps.slice(0, 3).map((l) => l.id)),
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const plotRef = useRef<uPlot | null>(null);

  const toggleChannel = useCallback((ch: string) => {
    setSelectedChannels((prev) =>
      prev.includes(ch) ? prev.filter((c) => c !== ch) : [...prev, ch],
    );
  }, []);

  const toggleLap = useCallback((lapId: number) => {
    setSelectedLaps((prev) => {
      const next = new Set(prev);
      if (next.has(lapId)) next.delete(lapId);
      else next.add(lapId);
      return next;
    });
  }, []);

  // Build and render uPlot chart
  useEffect(() => {
    if (!containerRef.current || selectedChannels.length === 0) {
      if (plotRef.current) {
        plotRef.current.destroy();
        plotRef.current = null;
      }
      return;
    }

    // Build data: first array is timestamps, rest are series
    // For simplicity, use timestamps from the first selected channel
    const firstCh = selectedChannels[0];
    const chData = samples[firstCh];
    if (!chData || chData.timestamps.length === 0) return;

    // Convert timestamps to seconds for uPlot (relative to first)
    const baseTs = chData.timestamps[0];
    const timestamps = chData.timestamps.map((t) => (t - baseTs) / 1000);

    const seriesData: (number | null)[][] = [];
    const seriesOpts: uPlot.Series[] = [];

    let colorIdx = 0;
    for (const ch of selectedChannels) {
      const data = samples[ch];
      if (!data) continue;

      // Align data to timestamps (simple: use values directly if same channel timestamps)
      const values = data.values.map((v) => v as number | null);
      seriesData.push(values);
      seriesOpts.push({
        label: ch,
        stroke: SERIES_COLORS[colorIdx % SERIES_COLORS.length],
        width: 2,
        scale: ch,
      });
      colorIdx++;
    }

    const axes: uPlot.Axis[] = [
      { label: "Time (s)" },
    ];

    // Add one Y axis per unique channel
    for (const ch of selectedChannels) {
      axes.push({
        label: ch,
        scale: ch,
        side: axes.length % 2 === 0 ? 1 : 3,
        grid: { show: axes.length === 1 },
      });
    }

    const opts: uPlot.Options = {
      width: containerRef.current.clientWidth,
      height: 400,
      series: [
        { label: "Time" },
        ...seriesOpts,
      ],
      axes,
      scales: {},
      cursor: { drag: { x: true, y: false } },
    };

    const plotData: uPlot.AlignedData = [
      timestamps,
      ...seriesData,
    ] as uPlot.AlignedData;

    if (plotRef.current) plotRef.current.destroy();
    plotRef.current = new uPlot(opts, plotData, containerRef.current);

    return () => {
      if (plotRef.current) {
        plotRef.current.destroy();
        plotRef.current = null;
      }
    };
  }, [selectedChannels, selectedLaps, samples]);

  // Handle resize
  useEffect(() => {
    if (!containerRef.current) return;
    const ro = new ResizeObserver(() => {
      if (plotRef.current && containerRef.current) {
        plotRef.current.setSize({
          width: containerRef.current.clientWidth,
          height: 400,
        });
      }
    });
    ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, []);

  return (
    <div className="telemetry-tab">
      <div className="telemetry-controls">
        <div className="channel-selector">
          <strong>Channels:</strong>
          {channels.map((ch) => (
            <label key={ch} className="selector-label">
              <input
                type="checkbox"
                checked={selectedChannels.includes(ch)}
                onChange={() => toggleChannel(ch)}
              />
              {ch}
            </label>
          ))}
        </div>
        <div className="lap-selector">
          <strong>Laps:</strong>
          {laps.map((lap) => (
            <label key={lap.id} className="selector-label">
              <input
                type="checkbox"
                checked={selectedLaps.has(lap.id)}
                onChange={() => toggleLap(lap.id)}
              />
              Lap {lap.lap_number}
            </label>
          ))}
        </div>
      </div>
      <div className="telemetry-chart" ref={containerRef} />
      {selectedChannels.length === 0 && (
        <div className="telemetry-empty">Select at least one channel to view telemetry.</div>
      )}
    </div>
  );
}
