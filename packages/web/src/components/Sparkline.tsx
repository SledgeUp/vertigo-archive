"use client";

/** Tiny Yes-price trend for list rows. `values` are probabilities 0..1, oldest first. */
export function Sparkline({ values, width = 56, height = 18 }: { values: number[]; width?: number; height?: number }) {
  const series = values.length > 1 ? values : [values[0] ?? 0.5, values[0] ?? 0.5];
  const min = Math.min(...series);
  const max = Math.max(...series);
  const span = Math.max(max - min, 0.02);
  const mid = (min + max) / 2;
  const lo = mid - span / 2;
  const points = series
    .map((v, i) => {
      const x = (i / (series.length - 1)) * width;
      const y = height - 2 - ((v - lo) / span) * (height - 4);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const up = series.at(-1)! >= series[0]!;
  return (
    <svg className={`sparkline ${up ? "is-up" : "is-down"}`} width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <polyline points={points} fill="none" strokeWidth="1.25" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
