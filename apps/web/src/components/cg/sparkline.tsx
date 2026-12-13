import { cn } from "@/lib/cn";

/** 7-day sparkline from CoinGecko's sparkline_in_7d. Colour follows the week's direction. */
export function Sparkline({
  values,
  width = 120,
  height = 36,
  className,
}: {
  values: number[];
  width?: number;
  height?: number;
  className?: string;
}) {
  const v = values.filter((x) => Number.isFinite(x));
  if (v.length < 2)
    return <span className={cn("inline-block text-muted", className)} style={{ width, height }} />;
  const min = Math.min(...v);
  const max = Math.max(...v);
  const span = max - min || 1;
  const pts = v.map(
    (y, i) =>
      [(i / (v.length - 1)) * width, height - 2 - ((y - min) / span) * (height - 4)] as const,
  );
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("");
  const up = v[v.length - 1]! >= v[0]!;
  const stroke = up ? "#34d399" : "#fb7185";
  const id = `spark-${up ? "u" : "d"}`;
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={className}
      aria-hidden
    >
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.18" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${d}L${width},${height}L0,${height}Z`} fill={`url(#${id})`} />
      <path d={d} fill="none" stroke={stroke} strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}
