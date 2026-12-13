"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { fmtUsd } from "@/lib/format";
import type { TimelineRow } from "@/lib/replay/types";

export interface ChartMark {
  t: string;
  label: string;
  /** Vertical rule style: checkpoints are solid, context marks dashed. */
  kind: "checkpoint" | "context";
}

export interface ChartLevel {
  price: number;
  label: string;
}

const H = 300;
const PAD = { l: 58, r: 16, t: 18, b: 30 };

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(720);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(
      ([e]) => e && setW(Math.max(300, Math.round(e.contentRect.width))),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

const etHour = (ms: number) =>
  new Date(ms).toLocaleString("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hour: "numeric",
    hourCycle: "h23",
  });

/**
 * Oracle (stepped, the price the market held) against the shadow price and its band, every 5
 * minutes, with the freeze and checkpoints marked and a cursor that the hour stepper drives.
 * Colours come from the design tokens: shadow `primary`, band `primary` tint, oracle `ice`.
 */
export function TimelineChart({
  rows,
  marks,
  levels = [],
  cursor,
  onCursor,
  testId,
}: {
  rows: TimelineRow[];
  marks: ChartMark[];
  levels?: ChartLevel[];
  cursor: number | null;
  onCursor?: (ms: number) => void;
  testId?: string;
}) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const g = useMemo(() => {
    const pts = rows.map((r) => ({
      t: new Date(r[0]).getTime(),
      s: r[1],
      lo: r[2],
      hi: r[3],
      o: r[5],
    }));
    const ts = pts.map((p) => p.t);
    const t0 = Math.min(...ts);
    const t1 = Math.max(...ts);
    const vals = pts
      .flatMap((p) => [p.s, p.lo, p.hi, p.o])
      .concat(levels.map((l) => l.price))
      .filter((v): v is number => v !== null && Number.isFinite(v));
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    const pad = (hi - lo) * 0.08 || hi * 0.01;
    lo -= pad;
    hi += pad;
    const x = (t: number) => PAD.l + ((t - t0) / Math.max(1, t1 - t0)) * (W - PAD.l - PAD.r);
    const y = (v: number) => PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
    const line = (get: (p: (typeof pts)[number]) => number | null, step = false) => {
      let d = "";
      let prev: number | null = null;
      for (const p of pts) {
        const v = get(p);
        if (v === null) {
          prev = null;
          continue;
        }
        const X = x(p.t).toFixed(1);
        const Y = y(v).toFixed(1);
        if (prev === null) d += `M${X},${Y}`;
        else d += step ? `H${X}V${Y}` : `L${X},${Y}`;
        prev = v;
      }
      return d;
    };
    const bandPts = pts.filter((p) => p.lo !== null && p.hi !== null);
    const band =
      bandPts.length > 1
        ? `M${bandPts.map((p) => `${x(p.t).toFixed(1)},${y(p.hi!).toFixed(1)}`).join("L")}` +
          `L${[...bandPts]
            .reverse()
            .map((p) => `${x(p.t).toFixed(1)},${y(p.lo!).toFixed(1)}`)
            .join("L")}Z`
        : "";
    const ticks = Array.from({ length: 5 }, (_, i) => lo + ((hi - lo) * i) / 4);
    const days: number[] = [];
    const startDay = new Date(t0);
    startDay.setUTCHours(0, 0, 0, 0);
    for (let d = startDay.getTime() + 86_400_000; d < t1; d += 86_400_000) days.push(d);
    return {
      pts,
      x,
      y,
      t0,
      t1,
      shadow: line((p) => p.s),
      oracle: line((p) => p.o, true),
      band,
      ticks,
      days,
    };
  }, [rows, levels, W]);

  const cur =
    cursor === null
      ? null
      : g.pts.reduce<(typeof g.pts)[number] | null>(
          (best, p) => (!best || Math.abs(p.t - cursor) < Math.abs(best.t - cursor) ? p : best),
          null,
        );

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!onCursor) return;
    const r = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - r.left;
    const frac = (px - PAD.l) / (W - PAD.l - PAD.r);
    if (frac < 0 || frac > 1) return;
    onCursor(g.t0 + frac * (g.t1 - g.t0));
  };

  return (
    <div ref={ref} className="relative w-full" data-testid={testId}>
      <svg
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        className="block touch-pan-y select-none"
        onPointerMove={(e) => e.buttons === 1 && onMove(e)}
        onPointerDown={onMove}
        role="img"
        aria-label="Oracle price against the shadow price over the weekend"
      >
        {g.ticks.map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={g.y(v)} y2={g.y(v)} stroke="var(--color-line)" />
            <text
              x={PAD.l - 8}
              y={g.y(v) + 4}
              textAnchor="end"
              className="fill-muted font-mono text-[10.5px]"
            >
              {v >= 100 ? v.toFixed(0) : v.toFixed(2)}
            </text>
          </g>
        ))}
        {g.days.map((d) => (
          <text
            key={d}
            x={g.x(d)}
            y={H - 10}
            textAnchor="middle"
            className="fill-faint text-[10.5px]"
          >
            {new Date(d).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })}
          </text>
        ))}
        {levels.map((l) => (
          <g key={l.label}>
            <line
              x1={PAD.l}
              x2={W - PAD.r}
              y1={g.y(l.price)}
              y2={g.y(l.price)}
              stroke="var(--color-faint)"
              strokeDasharray="2 4"
            />
            <text
              x={W - PAD.r - 2}
              y={g.y(l.price) - 4}
              textAnchor="end"
              className="fill-muted text-[10.5px]"
            >
              {l.label}
            </text>
          </g>
        ))}
        {marks.map((m) => {
          const t = new Date(m.t).getTime();
          if (t < g.t0 || t > g.t1) return null;
          return (
            <g key={m.label}>
              <line
                x1={g.x(t)}
                x2={g.x(t)}
                y1={PAD.t}
                y2={H - PAD.b}
                stroke={m.kind === "checkpoint" ? "var(--color-primary-2)" : "var(--color-faint)"}
                strokeDasharray={m.kind === "checkpoint" ? undefined : "3 4"}
                strokeOpacity={0.8}
              />
              <text x={g.x(t) + 4} y={PAD.t + 10} className="fill-body text-[10.5px] font-medium">
                {m.label}
              </text>
            </g>
          );
        })}
        {g.band && <path d={g.band} fill="var(--color-primary)" fillOpacity={0.16} />}
        <path d={g.oracle} fill="none" stroke="var(--color-ice)" strokeWidth={2} />
        <path d={g.shadow} fill="none" stroke="var(--color-primary)" strokeWidth={1.6} />
        {cur && (
          <g>
            <line
              x1={g.x(cur.t)}
              x2={g.x(cur.t)}
              y1={PAD.t}
              y2={H - PAD.b}
              stroke="var(--color-ink)"
              strokeOpacity={0.5}
            />
            {cur.o !== null && (
              <circle cx={g.x(cur.t)} cy={g.y(cur.o)} r={4} fill="var(--color-ice)" />
            )}
            {cur.s !== null && (
              <circle cx={g.x(cur.t)} cy={g.y(cur.s)} r={4} fill="var(--color-primary)" />
            )}
          </g>
        )}
      </svg>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[11.5px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-[3px] w-4 rounded-pill bg-ice" aria-hidden /> Oracle (the price the
          market held)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-[3px] w-4 rounded-pill bg-primary" aria-hidden /> Shadow price
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-[7px] w-4 rounded-[2px] bg-primary/20" aria-hidden /> Band
        </span>
        {cur && (
          <span className="t-num ml-auto text-body" data-testid="chart-readout">
            {etHour(cur.t)} ET · oracle {fmtUsd(cur.o)} · shadow {fmtUsd(cur.s)}
          </span>
        )}
      </div>
    </div>
  );
}
