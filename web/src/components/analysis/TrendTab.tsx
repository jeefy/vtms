import { useRef, useEffect } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { useTrends } from "../../hooks/useReport";

interface TrendTabProps {
  driverId: number | null;
}

export function TrendTab({ driverId }: TrendTabProps) {
  const { trends, loading, error } = useTrends(driverId, 30);
  const containerRef = useRef<HTMLDivElement>(null);
  const plotRef = useRef<uPlot | null>(null);

  useEffect(() => {
    if (!containerRef.current || trends.length === 0) {
      if (plotRef.current) {
        plotRef.current.destroy();
        plotRef.current = null;
      }
      return;
    }

    // Reverse so oldest is first (left) on the chart
    const sorted = [...trends].reverse();

    // X-axis: sequential index (labeled with session dates)
    const xValues = sorted.map((_, i) => i);
    const bestValues = sorted.map((t) => (t.best_ms !== null ? t.best_ms / 1000 : null));
    const avgValues = sorted.map((t) => (t.avg_ms !== null ? t.avg_ms / 1000 : null));
    const labels = sorted.map((t) => t.label);

    const opts: uPlot.Options = {
      width: containerRef.current.clientWidth,
      height: 350,
      series: [
        { label: "Session" },
        {
          label: "Best Lap (s)",
          stroke: "#4CAF50",
          width: 2,
          points: { show: true, size: 6 },
        },
        {
          label: "Avg Lap (s)",
          stroke: "#FF9800",
          width: 2,
          dash: [6, 3],
          points: { show: true, size: 4 },
        },
      ],
      axes: [
        {
          label: "Session",
          values: (_self: uPlot, splits: number[]) =>
            splits.map((i) => labels[Math.round(i)] ?? ""),
        },
        { label: "Lap Time (s)", side: 3 },
      ],
      cursor: { drag: { x: true, y: false } },
    };

    const data: uPlot.AlignedData = [
      xValues,
      bestValues,
      avgValues,
    ] as unknown as uPlot.AlignedData;

    if (plotRef.current) plotRef.current.destroy();
    plotRef.current = new uPlot(opts, data, containerRef.current);

    return () => {
      if (plotRef.current) {
        plotRef.current.destroy();
        plotRef.current = null;
      }
    };
  }, [trends]);

  // Resize
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const ro = new ResizeObserver(() => {
      if (plotRef.current && container) {
        plotRef.current.setSize({ width: container.clientWidth, height: 350 });
      }
    });
    ro.observe(container);
    return () => ro.disconnect();
  }, []);

  if (loading) return <div className="trend-loading">Loading trends...</div>;
  if (error) return <div className="trend-error">Error: {error}</div>;
  if (trends.length === 0) {
    return <div className="trend-empty">No trend data available. Complete sessions with laps to see trends.</div>;
  }

  return (
    <div className="trend-tab">
      <div className="trend-chart" ref={containerRef} />
      <table className="trend-table">
        <thead>
          <tr>
            <th>Session</th>
            <th>Date</th>
            <th>Driver</th>
            <th>Laps</th>
            <th>Best</th>
            <th>Avg</th>
            <th>Std Dev</th>
          </tr>
        </thead>
        <tbody>
          {trends.map((t) => (
            <tr key={t.id}>
              <td>{t.label}</td>
              <td>{t.session_date}</td>
              <td>{t.driver_name ?? "—"}</td>
              <td>{t.lap_count}</td>
              <td>{t.best_ms !== null ? (t.best_ms / 1000).toFixed(3) : "—"}s</td>
              <td>{t.avg_ms !== null ? (t.avg_ms / 1000).toFixed(3) : "—"}s</td>
              <td>{t.stddev_ms !== null ? (t.stddev_ms / 1000).toFixed(2) : "—"}s</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
