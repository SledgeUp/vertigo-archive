"use client";

import { useMemo, useRef, useState } from "react";

export interface ChartPoint {
  time: number;
  /** Yes probability, 0..1. */
  yes: number;
  /** Tooltip line under the value, e.g. "Yes bought · 1.99 vTEST". */
  note: string;
}

const W = 640;
const H = 220;
const PAD = { top: 16, right: 52, bottom: 26, left: 8 };

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const shortTime = (t: number) =>
  new Date(t * 1000).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

/**
 * Yes-probability step chart. The y domain auto-fits the data (at least 10 points wide) so small
 * moves stay visible; the axis labels say exactly where it sits. Crosshair snaps to the nearest
 * point. `until` extends the last price to now or the close, whichever is first.
 */
export function PriceChart({ points, until }: { points: ChartPoint[]; until: number }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);

  const geometry = useMemo(() => {
    if (!points.length) return null;
    const t0 = points[0]!.time;
    const t1 = Math.max(until, points.at(-1)!.time + 60);
    const values = points.map((p) => p.yes);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = Math.max(max - min, 0.1);
    const mid = (min + max) / 2;
    const lo = Math.max(0, Math.min(mid - span * 0.65, 1 - span * 1.3));
    const hi = Math.min(1, lo + span * 1.3);
    const x = (t: number) => PAD.left + ((t - t0) / Math.max(1, t1 - t0)) * (W - PAD.left - PAD.right);
    const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo)) * (H - PAD.top - PAD.bottom);
    let line = `M ${x(points[0]!.time)} ${y(points[0]!.yes)}`;
    for (let i = 1; i < points.length; i++) {
      line += ` H ${x(points[i]!.time)} V ${y(points[i]!.yes)}`;
    }
    line += ` H ${x(t1)}`;
    const area = `${line} V ${H - PAD.bottom} H ${x(points[0]!.time)} Z`;
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => lo + (hi - lo) * f);
    return { x, y, line, area, ticks, t0, t1 };
  }, [points, until]);

  if (!geometry) {
    return (
      <div className="price-chart price-chart--empty">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          <line x1={PAD.left} x2={W - PAD.right} y1={H / 2} y2={H / 2} className="pc-line pc-line--flat" />
        </svg>
        <span className="pc-empty">No trades yet · price opens at 50%</span>
      </div>
    );
  }

  const { x, y, line, area, ticks, t0, t1 } = geometry;
  const active = hover === null ? null : points[hover]!;

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = svgRef.current!.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    let best = 0;
    for (let i = 1; i < points.length; i++) {
      if (Math.abs(x(points[i]!.time) - px) < Math.abs(x(points[best]!.time) - px)) best = i;
    }
    setHover(best);
  };

  return (
    <div className="price-chart">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Yes price over time, now ${pct(points.at(-1)!.yes)}`}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id="pc-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="var(--chart-line)" stopOpacity="0.22" />
            <stop offset="1" stopColor="var(--chart-line)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((v, i) => (
          <g key={i}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} className="pc-grid" />
            <text x={W - PAD.right + 8} y={y(v) + 4} className="pc-axis">
              {(v * 100).toFixed(0)}%
            </text>
          </g>
        ))}
        <text x={PAD.left} y={H - 6} className="pc-axis">
          {shortTime(t0)}
        </text>
        <text x={W - PAD.right} y={H - 6} className="pc-axis" textAnchor="end">
          {until > Date.now() / 1000 ? "Now" : shortTime(t1)}
        </text>
        <path d={area} fill="url(#pc-fill)" />
        <path d={line} className="pc-line" />
        {points.map((p, i) =>
          i === 0 ? null : (
            <circle key={i} cx={x(p.time)} cy={y(p.yes)} r={4} className={`pc-dot${hover === i ? " is-active" : ""}`} />
          ),
        )}
        {active && (
          <line x1={x(active.time)} x2={x(active.time)} y1={PAD.top} y2={H - PAD.bottom} className="pc-cross" />
        )}
      </svg>
      {active && (
        <div
          className="pc-tip"
          style={{
            left: `${(x(active.time) / W) * 100}%`,
            top: `${(y(active.yes) / H) * 100}%`,
            transform: `translate(${x(active.time) / W < 0.2 ? "-8%" : x(active.time) / W > 0.8 ? "-92%" : "-50%"}, calc(-100% - 12px))`,
          }}
          role="status"
        >
          <b>{pct(active.yes)}</b>
          <span>{active.note}</span>
          <span className="pc-tip-time">{shortTime(active.time)}</span>
        </div>
      )}
    </div>
  );
}
