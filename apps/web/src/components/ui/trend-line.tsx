import { cn } from "@/lib/cn";

/**
 * Responsive line chart for highlight cards: fills its box, stroke stays 1.5px at any size, a dot
 * marks the last point. Brand colour, never a risk colour. Fewer than two points draw nothing.
 */
export function TrendLine({ points, className }: { points: number[]; className?: string }) {
  if (points.length < 2) return <div className={className} aria-hidden />;
  const lo = Math.min(...points);
  const hi = Math.max(...points);
  const span = hi - lo || 1;
  const W = 100;
  const H = 40;
  const xy = points.map(
    (p, i) => [(i / (points.length - 1)) * W, H - 3 - ((p - lo) / span) * (H - 6)] as const,
  );
  const d = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`).join("");
  const last = xy[xy.length - 1]!;
  return (
    <div className={cn("relative", className)} aria-hidden>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="absolute inset-0 size-full overflow-visible"
      >
        <path
          d={d}
          fill="none"
          stroke="var(--color-primary)"
          strokeWidth="1.5"
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div
        className="absolute size-2 -translate-1/2 rounded-full bg-primary ring-4 ring-primary/15"
        style={{ left: `${last[0]}%`, top: `${(last[1] / H) * 100}%` }}
      />
    </div>
  );
}
