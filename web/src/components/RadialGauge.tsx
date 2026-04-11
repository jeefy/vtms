import React, { useMemo } from "react";
import type { GaugeZone } from "../types/telemetry";
import type { GaugeConfigEntry } from "../types/config";

interface RadialGaugeProps {
  config: GaugeConfigEntry;
  value: number;
  /** Show peak marker if provided */
  peak?: number;
  /** Show min value in readout */
  min?: number;
  /** Show max value in readout */
  max?: number;
}

const SIZE = 200;
const CENTER = SIZE / 2;
const RADIUS = 80;
const NEEDLE_LENGTH = 65;
const TICK_OUTER = RADIUS + 2;
const TICK_INNER_MAJOR = RADIUS - 10;
const TICK_INNER_MINOR = RADIUS - 5;

// Gauge arc: from 225deg (bottom-left) to -45deg (bottom-right) = 270deg sweep
const ARC_START = 225;
const ARC_END = -45;
const ARC_SWEEP = ARC_START - ARC_END; // 270

function polarToCartesian(angle: number, r: number): [number, number] {
  const rad = (angle * Math.PI) / 180;
  return [CENTER + r * Math.cos(rad), CENTER - r * Math.sin(rad)];
}

function valueToAngle(value: number, min: number, max: number): number {
  const range = max - min;
  const ratio = range === 0 ? 0 : Math.max(0, Math.min(1, (value - min) / range));
  return ARC_START - ratio * ARC_SWEEP;
}

function describeArc(
  startAngle: number,
  endAngle: number,
  r: number
): string {
  const [sx, sy] = polarToCartesian(startAngle, r);
  const [ex, ey] = polarToCartesian(endAngle, r);
  const sweep = startAngle - endAngle;
  const largeArc = sweep > 180 ? 1 : 0;
  return `M ${sx} ${sy} A ${r} ${r} 0 ${largeArc} 1 ${ex} ${ey}`;
}

function ZoneArc({ zone, min, max }: { zone: GaugeZone; min: number; max: number }) {
  const startAngle = valueToAngle(Math.max(zone.from, min), min, max);
  const endAngle = valueToAngle(Math.min(zone.to, max), min, max);
  if (startAngle === endAngle) return null;

  return (
    <path
      d={describeArc(startAngle, endAngle, RADIUS)}
      fill="none"
      stroke={zone.color}
      strokeWidth={6}
      strokeLinecap="round"
      opacity={0.7}
    />
  );
}

function RadialGauge({ config, value, peak, min: sessionMin, max: sessionMax }: RadialGaugeProps) {
  const { min, max, label, unit, zones, decimals = 0 } = config;
  const clampedValue = Math.max(min, Math.min(max, isNaN(value) ? min : value));
  const needleAngle = valueToAngle(clampedValue, min, max);
  const [nx, ny] = polarToCartesian(needleAngle, NEEDLE_LENGTH);

  // Generate tick marks
  const ticks = useMemo(() => {
    const count = 10;
    const result = [];
    for (let i = 0; i <= count; i++) {
      const v = min + (i / count) * (max - min);
      const angle = valueToAngle(v, min, max);
      const isMajor = i % 2 === 0;
      const inner = isMajor ? TICK_INNER_MAJOR : TICK_INNER_MINOR;
      const [ox, oy] = polarToCartesian(angle, TICK_OUTER);
      const [ix, iy] = polarToCartesian(angle, inner);
      result.push({ ox, oy, ix, iy, v, isMajor, angle });
    }
    return result;
  }, [min, max]);

  // Determine current zone color for the value display
  const valueColor = useMemo(() => {
    if (!zones || zones.length === 0) return "#e8ecf4";
    const zone = zones.find((z) => clampedValue >= z.from && clampedValue <= z.to);
    return zone?.color ?? "#e8ecf4";
  }, [zones, clampedValue]);

  const displayValue = isNaN(value) ? "--" : clampedValue.toFixed(decimals);

  // Unique filter ID per gauge instance to avoid collisions
  const filterId = useMemo(() => `glow-${label.replace(/\s+/g, "-").toLowerCase()}`, [label]);

  return (
    <div className="radial-gauge">
      <svg viewBox={`0 15 ${SIZE} ${SIZE - 20}`} width="100%" height="100%" preserveAspectRatio="xMidYMid meet">
        <defs>
          {/* Needle glow filter */}
          <filter id={filterId} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          {/* Subtle radial gradient for gauge face */}
          <radialGradient id={`${filterId}-bg`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(255,255,255,0.03)" />
            <stop offset="100%" stopColor="rgba(0,0,0,0)" />
          </radialGradient>
        </defs>

        {/* Subtle gauge face */}
        <circle cx={CENTER} cy={CENTER} r={RADIUS - 2} fill={`url(#${filterId}-bg)`} />

        {/* Background arc */}
        <path
          d={describeArc(ARC_START, ARC_END, RADIUS)}
          fill="none"
          stroke="#2a3352"
          strokeWidth={8}
          strokeLinecap="round"
        />

        {/* Zone arcs */}
        {zones?.map((zone, i) => (
          <ZoneArc key={i} zone={zone} min={min} max={max} />
        ))}

        {/* Tick marks */}
        {ticks.map((t, i) => (
          <g key={i}>
            <line
              x1={t.ox}
              y1={t.oy}
              x2={t.ix}
              y2={t.iy}
              stroke={t.isMajor ? "#8b95b0" : "#5c6784"}
              strokeWidth={t.isMajor ? 2 : 1}
            />
            {t.isMajor && (
              <text
                x={polarToCartesian(t.angle, RADIUS - 18)[0]}
                y={polarToCartesian(t.angle, RADIUS - 18)[1]}
                textAnchor="middle"
                dominantBaseline="central"
                fill="#8b95b0"
                fontSize="10"
                fontFamily="'JetBrains Mono', monospace"
              >
                {Math.round(t.v)}
              </text>
            )}
          </g>
        ))}

        {/* Needle with glow */}
        <line
          x1={CENTER}
          y1={CENTER}
          x2={nx}
          y2={ny}
          stroke={valueColor}
          strokeWidth={2.5}
          strokeLinecap="round"
          filter={`url(#${filterId})`}
          style={{ transition: "all 0.3s ease-out" }}
        />
        {/* Needle center cap */}
        <circle cx={CENTER} cy={CENTER} r={5} fill={valueColor} opacity={0.9} />
        <circle cx={CENTER} cy={CENTER} r={3} fill="#0c0f18" />

        {/* Value display */}
        <text
          x={CENTER}
          y={CENTER + 30}
          textAnchor="middle"
          fill={valueColor}
          fontSize="22"
          fontWeight="bold"
          fontFamily="'Rajdhani', sans-serif"
        >
          {displayValue}
        </text>
        <text
          x={CENTER}
          y={CENTER + 44}
          textAnchor="middle"
          fill="#5c6784"
          fontSize="10"
          fontFamily="'JetBrains Mono', monospace"
          fontWeight="500"
        >
          {unit}
        </text>

        {/* Min / Max readout */}
        {sessionMin != null && sessionMax != null && !isNaN(sessionMin) && !isNaN(sessionMax) && (
          <text
            x={CENTER}
            y={CENTER + 56}
            textAnchor="middle"
            fill="#5c6784"
            fontSize="8"
            fontFamily="'JetBrains Mono', monospace"
          >
            {`${sessionMin.toFixed(decimals)} \u2013 ${sessionMax.toFixed(decimals)}`}
          </text>
        )}

        {/* Peak hold marker */}
        {peak != null && !isNaN(peak) && (() => {
          const peakClamped = Math.max(min, Math.min(max, peak));
          const peakAngle = valueToAngle(peakClamped, min, max);
          const [px, py] = polarToCartesian(peakAngle, RADIUS + 6);
          const [p1x, p1y] = polarToCartesian(peakAngle + 2, RADIUS + 12);
          const [p2x, p2y] = polarToCartesian(peakAngle - 2, RADIUS + 12);
          return (
            <polygon
              points={`${px},${py} ${p1x},${p1y} ${p2x},${p2y}`}
              fill="#f59e0b"
              opacity={0.85}
            />
          );
        })()}

        {/* Label */}
        <text
          x={CENTER}
          y={SIZE - 10}
          textAnchor="middle"
          fill="#8b95b0"
          fontSize="12"
          fontWeight="600"
          fontFamily="'Rajdhani', sans-serif"
          letterSpacing="0.08em"
          style={{ textTransform: "uppercase" }}
        >
          {label}
        </text>
      </svg>
    </div>
  );
}

export default React.memo(RadialGauge, (prev, next) => {
  return (
    prev.value === next.value &&
    prev.peak === next.peak &&
    prev.min === next.min &&
    prev.max === next.max &&
    prev.config.min === next.config.min &&
    prev.config.max === next.config.max &&
    prev.config.label === next.config.label &&
    prev.config.unit === next.config.unit &&
    prev.config.decimals === next.config.decimals &&
    prev.config.zones === next.config.zones
  );
});
