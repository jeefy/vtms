import { useRef, useEffect, useState, useCallback } from "react";
import type { PersistedLap, GpsTracePoint } from "../../types/session";
import type { SectorTime } from "../../types/analysis";

/** HSL interpolation from green (slow) to red (fast) */
function speedColor(speed: number, minSpeed: number, maxSpeed: number): string {
  if (maxSpeed <= minSpeed) return "hsl(120, 80%, 50%)";
  const ratio = (speed - minSpeed) / (maxSpeed - minSpeed);
  // 120 = green, 0 = red
  const hue = 120 - ratio * 120;
  return `hsl(${hue}, 80%, 50%)`;
}

interface TrackMapTabProps {
  laps: PersistedLap[];
  sectors: Record<number, SectorTime[]>;
}

export function TrackMapTab({ laps, sectors }: TrackMapTabProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [selectedLapIds, setSelectedLapIds] = useState<Set<number>>(() => {
    // Default: select the best lap
    if (laps.length === 0) return new Set();
    const best = laps.reduce((a, b) => (a.duration_ms < b.duration_ms ? a : b));
    return new Set([best.id]);
  });

  const toggleLap = useCallback((id: number) => {
    setSelectedLapIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Collect all selected laps with GPS traces
    const traces: Array<{ lapId: number; trace: GpsTracePoint[]; color: string }> = [];
    const colors = ["#2196F3", "#FF9800", "#4CAF50", "#E91E63", "#9C27B0"];
    let colorIdx = 0;

    for (const lap of laps) {
      if (!selectedLapIds.has(lap.id) || !lap.gps_trace || lap.gps_trace.length === 0) continue;
      traces.push({
        lapId: lap.id,
        trace: lap.gps_trace,
        color: colors[colorIdx % colors.length],
      });
      colorIdx++;
    }

    if (traces.length === 0) {
      canvas.width = container.clientWidth;
      canvas.height = 400;
      ctx.fillStyle = "#1a1a2e";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#888";
      ctx.font = "16px monospace";
      ctx.textAlign = "center";
      ctx.fillText("No GPS data for selected laps", canvas.width / 2, 200);
      return;
    }

    // Compute bounding box across all traces
    let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
    let minSpeed = Infinity, maxSpeed = -Infinity;
    for (const { trace } of traces) {
      for (const p of trace) {
        minLat = Math.min(minLat, p.lat);
        maxLat = Math.max(maxLat, p.lat);
        minLng = Math.min(minLng, p.lng);
        maxLng = Math.max(maxLng, p.lng);
        if (p.speed !== null) {
          minSpeed = Math.min(minSpeed, p.speed);
          maxSpeed = Math.max(maxSpeed, p.speed);
        }
      }
    }

    const padding = 40;
    const w = container.clientWidth;
    const h = 400;
    canvas.width = w;
    canvas.height = h;

    const drawW = w - padding * 2;
    const drawH = h - padding * 2;
    const latRange = maxLat - minLat || 0.001;
    const lngRange = maxLng - minLng || 0.001;
    const scale = Math.min(drawW / lngRange, drawH / latRange);

    const toX = (lng: number) => padding + (lng - minLng) * scale + (drawW - lngRange * scale) / 2;
    const toY = (lat: number) => h - padding - (lat - minLat) * scale - (drawH - latRange * scale) / 2;

    // Clear
    ctx.fillStyle = "#1a1a2e";
    ctx.fillRect(0, 0, w, h);

    // Draw each trace
    for (const { trace } of traces) {
      for (let i = 1; i < trace.length; i++) {
        const p0 = trace[i - 1];
        const p1 = trace[i];
        const speed = p1.speed ?? 0;
        ctx.strokeStyle = speedColor(speed, minSpeed, maxSpeed);
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(toX(p0.lng), toY(p0.lat));
        ctx.lineTo(toX(p1.lng), toY(p1.lat));
        ctx.stroke();
      }

      // Start/Finish marker
      if (trace.length > 0) {
        const start = trace[0];
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.arc(toX(start.lng), toY(start.lat), 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ccc";
        ctx.font = "11px monospace";
        ctx.fillText("S/F", toX(start.lng) + 8, toY(start.lat) - 8);
      }
    }

    // Speed legend
    const legendW = 120;
    const legendH = 12;
    const legendX = w - padding - legendW;
    const legendY = padding / 2;
    for (let i = 0; i < legendW; i++) {
      ctx.fillStyle = speedColor(
        minSpeed + (i / legendW) * (maxSpeed - minSpeed),
        minSpeed,
        maxSpeed,
      );
      ctx.fillRect(legendX + i, legendY, 1, legendH);
    }
    ctx.fillStyle = "#ccc";
    ctx.font = "10px monospace";
    ctx.textAlign = "left";
    ctx.fillText(`${minSpeed.toFixed(0)}`, legendX, legendY + legendH + 12);
    ctx.textAlign = "right";
    ctx.fillText(`${maxSpeed.toFixed(0)} m/s`, legendX + legendW, legendY + legendH + 12);
  }, [laps, selectedLapIds, sectors]);

  // Resize handling
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const ro = new ResizeObserver(() => {
      // Re-trigger render by forcing state update
      setSelectedLapIds((prev) => new Set(prev));
    });
    ro.observe(container);
    return () => ro.disconnect();
  }, []);

  return (
    <div className="track-map-tab">
      <div className="track-lap-selector">
        <strong>Laps:</strong>
        {laps
          .filter((l) => l.gps_trace && l.gps_trace.length > 0)
          .map((lap) => (
            <label key={lap.id} className="selector-label">
              <input
                type="checkbox"
                checked={selectedLapIds.has(lap.id)}
                onChange={() => toggleLap(lap.id)}
              />
              Lap {lap.lap_number}
            </label>
          ))}
      </div>
      <div className="track-canvas-container" ref={containerRef}>
        <canvas ref={canvasRef} />
      </div>
    </div>
  );
}
