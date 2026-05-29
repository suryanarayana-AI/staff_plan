"use client";

import { radarPoints, gridPolygon, polarToCartesian } from "@/lib/matrix-utils";

type DataPoint = { label: string; value: number };

type Props = {
  data: DataPoint[];
  size?: number;
  maxValue?: number;
  color?: string;
  fillOpacity?: number;
  showLabels?: boolean;
  overlay?: { data: DataPoint[]; color: string } | null;
  className?: string;
};

const GRID_LEVELS = 5;

export default function RadarChart({
  data, size = 200, maxValue = 5, color = "#3B82F6",
  fillOpacity = 0.2, showLabels = true, overlay = null, className = "",
}: Props) {
  const cx = size / 2;
  const cy = size / 2;
  const maxR = size / 2 - (showLabels ? 36 : 12);
  const n = data.length;
  if (n < 3) return null;

  const values = data.map((d) => d.value);
  const labels = data.map((d) => d.label);

  return (
    <svg viewBox={`0 0 ${size} ${size}`} className={className} style={{ width: "100%", maxWidth: size }}>
      {/* Grid rings */}
      {Array.from({ length: GRID_LEVELS }, (_, i) => {
        const r = (maxR / GRID_LEVELS) * (i + 1);
        return (
          <polygon key={i} points={gridPolygon(n, cx, cy, r)}
            fill="none" stroke="#E5E7EB" strokeWidth={i === GRID_LEVELS - 1 ? 0.8 : 0.4} />
        );
      })}

      {/* Axis lines */}
      {Array.from({ length: n }, (_, i) => {
        const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
        const p = polarToCartesian(cx, cy, maxR, angle);
        return <line key={i} x1={cx} y1={cy} x2={p.x} y2={p.y} stroke="#D1D5DB" strokeWidth={0.4} />;
      })}

      {/* Overlay data polygon */}
      {overlay && (
        <>
          <polygon points={radarPoints(overlay.data.map((d) => d.value), cx, cy, maxR, maxValue)}
            fill={overlay.color} fillOpacity={0.1} stroke={overlay.color} strokeWidth={1} strokeDasharray="4 2" />
          {overlay.data.map((d, i) => {
            const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
            const r = (d.value / maxValue) * maxR;
            const p = polarToCartesian(cx, cy, r, angle);
            return <circle key={i} cx={p.x} cy={p.y} r={2.5} fill={overlay.color} opacity={0.5} />;
          })}
        </>
      )}

      {/* Main data polygon */}
      <polygon points={radarPoints(values, cx, cy, maxR, maxValue)}
        fill={color} fillOpacity={fillOpacity} stroke={color} strokeWidth={1.5} />

      {/* Data points */}
      {values.map((v, i) => {
        const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
        const r = (v / maxValue) * maxR;
        const p = polarToCartesian(cx, cy, r, angle);
        return <circle key={i} cx={p.x} cy={p.y} r={3} fill={color} stroke="white" strokeWidth={1.5} />;
      })}

      {/* Labels */}
      {showLabels && labels.map((label, i) => {
        const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
        const p = polarToCartesian(cx, cy, maxR + 14, angle);
        const anchor = Math.abs(p.x - cx) < 2 ? "middle" : p.x > cx ? "start" : "end";
        const shortLabel = label.length > 12 ? label.slice(0, 11) + "…" : label;
        return (
          <text key={i} x={p.x} y={p.y} textAnchor={anchor} dominantBaseline="central"
            className="fill-gray-500" style={{ fontSize: 9 }}>
            {shortLabel}
          </text>
        );
      })}
    </svg>
  );
}
