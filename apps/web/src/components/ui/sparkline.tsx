import { cn } from "@/lib/cn";

/** Tiny line chart (CoinGecko 7-day sparkline). Up = ice, down = muted; never a risk colour. */
export function Sparkline({
  points,
  width = 88,
  height = 28,
  className,
}: {
  points: number[];
  width?: number;
  height?: number;
  className?: string;
}) {
  if (points.length < 2) return <span className="t-num text-[12px] text-faint">—</span>;
  const lo = Math.min(...points);
  const hi = Math.max(...points);
  const span = hi - lo || 1;
  const step = width / (points.length - 1);
  const xy = points.map(
    (p, i) => [i * step, height - 2 - ((p - lo) / span) * (height - 4)] as const,
  );
  const d = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
  const up = points[points.length - 1]! >= points[0]!;
  const id = `spark-${up ? "u" : "d"}`;
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      className={cn("overflow-visible", className)}
      aria-hidden
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop
            offset="0"
            stopColor={up ? "var(--color-ice)" : "var(--color-muted)"}
            stopOpacity="0.25"
          />
          <stop
            offset="1"
            stopColor={up ? "var(--color-ice)" : "var(--color-muted)"}
            stopOpacity="0"
          />
        </linearGradient>
      </defs>
      <path d={`${d}L${width} ${height}L0 ${height}Z`} fill={`url(#${id})`} />
      <path
        d={d}
        fill="none"
        stroke={up ? "var(--color-ice)" : "var(--color-muted)"}
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Signed percent change with an arrow glyph. `v` is already in percent (CoinGecko units). */
export function Change({ v, className }: { v: number | null | undefined; className?: string }) {
  if (v === null || v === undefined || !Number.isFinite(v))
    return <span className={cn("t-num text-faint", className)}>—</span>;
  const up = v >= 0;
  return (
    <span
      className={cn(
        "t-num inline-flex items-center gap-0.5",
        up ? "text-ice" : "text-muted",
        className,
      )}
    >
      <svg viewBox="0 0 8 8" className="size-2" aria-hidden>
        <path d={up ? "M4 1.5 7 6H1z" : "M4 6.5 1 2h6z"} fill="currentColor" />
      </svg>
      {Math.abs(v).toFixed(2)}%
    </span>
  );
}
