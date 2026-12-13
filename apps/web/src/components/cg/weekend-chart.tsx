"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import type { CgChart } from "@/lib/cg/types";
import { fmtUsd } from "@/lib/format";

const H = 300;
const PAD = { l: 8, r: 64, t: 28, b: 28 };
const RANGES = [
  { id: "2d", label: "2D", sec: 2 * 86_400 },
  { id: "5d", label: "5D", sec: 5 * 86_400 },
  { id: "all", label: "10D", sec: Infinity },
] as const;
export type WeekendRange = (typeof RANGES)[number]["id"];

const etFmt = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "short",
  hour: "numeric",
  minute: "2-digit",
});
const dayFmt = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "short",
  day: "numeric",
});

/**
 * Pool price (CoinGecko onchain OHLCV, 15-minute candles) and the aggregate tokenized price
 * (/rwas/{id}/market_chart, hourly) across the last weekends, with the oracle freeze shaded and the
 * frozen lending-oracle price drawn across the current freeze.
 */
export function WeekendChart({
  chart,
  oracle,
  symbol,
  className,
  range: rangeProp,
  hideRanges,
}: {
  chart: CgChart;
  oracle?: number | null;
  symbol: string;
  className?: string;
  /** Controlled range; the parent draws its own pills. */
  range?: WeekendRange;
  hideRanges?: boolean;
}) {
  const [rangeState, setRange] = useState<WeekendRange>("5d");
  const range = rangeProp ?? rangeState;
  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(1000);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(
      ([e]) => e && setW(Math.max(320, Math.round(e.contentRect.width))),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const view = useMemo(() => {
    const last = Math.max(chart.candles.at(-1)?.t ?? 0, chart.aggregate.at(-1)?.[0] ?? 0);
    const sec = RANGES.find((r) => r.id === range)!.sec;
    const from = Number.isFinite(sec) ? last - sec : -Infinity;
    const candles = chart.candles.filter((c) => c.t >= from);
    const agg = chart.aggregate.filter(([t]) => t >= from);
    const xs = [...candles.map((c) => c.t), ...agg.map(([t]) => t)];
    if (xs.length < 2) return null;
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    const ys = [...candles.flatMap((c) => [c.l, c.h]), ...agg.map(([, p]) => p)];
    if (oracle) ys.push(oracle);
    // Trim wick outliers so one bad print does not flatten the chart.
    const sorted = [...ys].sort((a, b) => a - b);
    const lo = sorted[Math.floor(sorted.length * 0.005)]!;
    const hi = sorted[Math.ceil(sorted.length * 0.995) - 1]!;
    const padY = (hi - lo) * 0.12 || hi * 0.01;
    const y0 = lo - padY;
    const y1 = hi + padY;
    const sx = (t: number) => PAD.l + ((t - x0) / (x1 - x0 || 1)) * (W - PAD.l - PAD.r);
    const sy = (p: number) => PAD.t + (1 - (p - y0) / (y1 - y0 || 1)) * (H - PAD.t - PAD.b);
    const line = candles
      .map((c, i) => `${i ? "L" : "M"}${sx(c.t).toFixed(1)},${sy(c.c).toFixed(1)}`)
      .join("");
    const area =
      candles.length > 1
        ? `${line}L${sx(candles.at(-1)!.t).toFixed(1)},${H - PAD.b}L${sx(candles[0]!.t).toFixed(1)},${H - PAD.b}Z`
        : "";
    const aggLine = agg
      .map(([t, p], i) => `${i ? "L" : "M"}${sx(t).toFixed(1)},${sy(p).toFixed(1)}`)
      .join("");
    const bands = chart.freezes
      .filter((f) => f.t2 > x0 && f.start < x1)
      .map((f) => ({
        frozen: [sx(Math.max(f.start, x0)), sx(Math.min(f.t1, x1))] as const,
        between: f.t1 < x1 ? ([sx(Math.max(f.t1, x0)), sx(Math.min(f.t2, x1))] as const) : null,
        f,
      }));
    const current = chart.freezes.find((f) => f.start <= x1 && f.t2 >= x1) ?? chart.freezes.at(-1);
    const oracleSeg =
      oracle && current && current.start < x1
        ? { x1: sx(Math.max(current.start, x0)), x2: sx(Math.min(x1, current.t1)), y: sy(oracle) }
        : null;
    const ticks = Array.from({ length: 5 }, (_, i) => y0 + ((i + 0.5) / 5) * (y1 - y0));
    const days: number[] = [];
    for (let t = Math.ceil(x0 / 86_400) * 86_400 + 5 * 3600; t < x1; t += 86_400) days.push(t);
    return { candles, agg, sx, sy, line, area, aggLine, bands, oracleSeg, ticks, days, x0, x1 };
  }, [chart, range, oracle, W]);

  if (!view)
    return (
      <p className="py-10 text-center text-[13px] text-muted">
        No candles from CoinGecko for this token yet.
      </p>
    );

  const hc = hover !== null ? view.candles[hover] : null;
  const hAgg = hc
    ? view.agg.reduce<[number, number] | null>(
        (best, p) => (!best || Math.abs(p[0] - hc.t) < Math.abs(best[0] - hc.t) ? p : best),
        null,
      )
    : null;

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = svgRef.current?.getBoundingClientRect();
    if (!r || view.candles.length === 0) return;
    const x = ((e.clientX - r.left) / r.width) * W;
    const t = view.x0 + ((x - PAD.l) / (W - PAD.l - PAD.r)) * (view.x1 - view.x0);
    let best = 0;
    for (let i = 1; i < view.candles.length; i++) {
      if (Math.abs(view.candles[i]!.t - t) < Math.abs(view.candles[best]!.t - t)) best = i;
    }
    setHover(best);
  };

  return (
    <div className={cn("flex flex-col gap-3", className)} data-testid="weekend-chart">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4 text-[12px] text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded bg-primary" /> {chart.pool?.name ?? symbol} pool, 15
            min
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0 w-4 border-t-2 border-dashed border-sky" /> Tokenized aggregate,
            hourly
          </span>
          {view.oracleSeg && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0 w-4 border-t-2 border-dotted border-ink" /> Lending oracle
              (frozen)
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-4 rounded-[3px] bg-primary/10" /> Oracle freeze
          </span>
        </div>
        {!hideRanges && (
          <div className="flex gap-1 rounded-pill border border-line-2 p-0.5">
            {RANGES.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setRange(r.id)}
                aria-pressed={range === r.id}
                className={cn(
                  "rounded-pill px-3 py-1 text-[12px] transition-colors",
                  range === r.id ? "bg-ink text-white" : "text-muted hover:text-ink",
                )}
              >
                {r.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="relative" ref={boxRef}>
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          width={W}
          height={H}
          className="block w-full touch-none select-none"
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
          role="img"
          aria-label={`${symbol} price across the weekend with the oracle freeze shaded`}
        >
          <defs>
            <linearGradient id="wc-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--color-primary)" stopOpacity="0.16" />
              <stop offset="100%" stopColor="var(--color-primary)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {view.bands.map(({ frozen, between, f }) => (
            <g key={f.start}>
              <rect
                x={frozen[0]}
                y={PAD.t - 18}
                width={Math.max(0, frozen[1] - frozen[0])}
                height={H - PAD.b - PAD.t + 18}
                fill="var(--color-primary)"
                opacity="0.07"
              />
              {between && (
                <rect
                  x={between[0]}
                  y={PAD.t - 18}
                  width={Math.max(0, between[1] - between[0])}
                  height={H - PAD.b - PAD.t + 18}
                  fill="var(--color-sky)"
                  opacity="0.05"
                />
              )}
              {frozen[1] - frozen[0] > 90 && (
                <text
                  x={frozen[0] + 8}
                  y={PAD.t - 6}
                  className="fill-primary text-[11px]"
                  style={{ fontSize: 11 }}
                >
                  Oracle frozen
                </text>
              )}
            </g>
          ))}
          {view.ticks.map((p) => (
            <g key={p}>
              <line
                x1={PAD.l}
                x2={W - PAD.r}
                y1={view.sy(p)}
                y2={view.sy(p)}
                stroke="var(--color-line-2)"
                strokeDasharray="2 4"
              />
              <text
                x={W - PAD.r + 8}
                y={view.sy(p) + 4}
                className="fill-muted"
                style={{ fontSize: 11, fontFamily: "var(--font-mono)" }}
              >
                {p >= 1000 ? p.toFixed(0) : p.toFixed(2)}
              </text>
            </g>
          ))}
          {view.days.map((t) => (
            <text
              key={t}
              x={view.sx(t)}
              y={H - 8}
              textAnchor="middle"
              className="fill-muted"
              style={{ fontSize: 11 }}
            >
              {dayFmt.format(new Date(t * 1000))}
            </text>
          ))}
          {view.area && <path d={view.area} fill="url(#wc-fill)" />}
          {view.aggLine && (
            <path
              d={view.aggLine}
              fill="none"
              stroke="var(--color-sky)"
              strokeWidth="1.5"
              strokeDasharray="5 4"
              vectorEffect="non-scaling-stroke"
            />
          )}
          <path
            d={view.line}
            fill="none"
            stroke="var(--color-primary)"
            strokeWidth="1.8"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
          {view.oracleSeg && (
            <g>
              <line
                x1={view.oracleSeg.x1}
                x2={view.oracleSeg.x2}
                y1={view.oracleSeg.y}
                y2={view.oracleSeg.y}
                stroke="var(--color-ink)"
                strokeWidth="1.5"
                strokeDasharray="2 3"
                vectorEffect="non-scaling-stroke"
              />
              <text
                x={view.oracleSeg.x2 - 6}
                y={view.oracleSeg.y + 16}
                textAnchor="end"
                style={{ fontSize: 11, paintOrder: "stroke" }}
                stroke="var(--color-surface)"
                strokeWidth={3}
                className="fill-ink"
              >
                oracle {fmtUsd(oracle)}
              </text>
            </g>
          )}
          {hc && (
            <g>
              <line
                x1={view.sx(hc.t)}
                x2={view.sx(hc.t)}
                y1={PAD.t - 18}
                y2={H - PAD.b}
                stroke="var(--color-ink)"
                strokeOpacity="0.25"
                vectorEffect="non-scaling-stroke"
              />
              <circle
                cx={view.sx(hc.t)}
                cy={view.sy(hc.c)}
                r="4"
                fill="var(--color-primary)"
                stroke="var(--color-surface)"
                strokeWidth="2"
              />
            </g>
          )}
        </svg>
        {hc && (
          <div
            className="pointer-events-none absolute top-2 rounded-[10px] border border-line bg-white/95 px-3 py-2 text-[12px] shadow-panel backdrop-blur"
            style={{
              left: `clamp(8px, calc(${(view.sx(hc.t) / W) * 100}% + 12px), calc(100% - 200px))`,
            }}
          >
            <div className="text-muted">{etFmt.format(new Date(hc.t * 1000))} ET</div>
            <div className="t-num text-ink">Pool {fmtUsd(hc.c)}</div>
            {hAgg && <div className="t-num text-sky">Aggregate {fmtUsd(hAgg[1])}</div>}
            {oracle && <div className="t-num text-muted">Oracle {fmtUsd(oracle)}</div>}
          </div>
        )}
      </div>
    </div>
  );
}
