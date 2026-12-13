"use client";

import { motion, useReducedMotion } from "motion/react";
import { useMemo, useState } from "react";
import { fmtUsd } from "@/lib/format";
import type { AssetDetail } from "@/lib/desk/types";

const W = 720;
const H = 220;
const PAD = { l: 8, r: 8, t: 12, b: 22 };

/** Shadow price with its band against the oracle price, over the recorded window. */
export function ShadowChart({ series }: { series: AssetDetail["series"] }) {
  const reduce = useReducedMotion();
  const [hover, setHover] = useState<number | null>(null);
  const g = useMemo(() => {
    if (series.length < 2) return null;
    const vals = series.flatMap((p) => [p.low, p.high, ...(p.oracle !== null ? [p.oracle] : [])]);
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    const padY = (hi - lo) * 0.12 || hi * 0.002;
    lo -= padY;
    hi += padY;
    const t0 = new Date(series[0]!.t).getTime();
    const t1 = new Date(series[series.length - 1]!.t).getTime();
    const x = (t: string) =>
      PAD.l + ((new Date(t).getTime() - t0) / Math.max(1, t1 - t0)) * (W - PAD.l - PAD.r);
    const y = (v: number) => PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
    const line = (pts: [number, number][]) =>
      pts.map(([a, b], i) => `${i ? "L" : "M"}${a.toFixed(1)},${b.toFixed(1)}`).join(" ");
    const shadow = line(series.map((p) => [x(p.t), y(p.shadow)]));
    const band =
      line(series.map((p) => [x(p.t), y(p.high)])) +
      " " +
      [...series]
        .reverse()
        .map((p) => `L${x(p.t).toFixed(1)},${y(p.low).toFixed(1)}`)
        .join(" ") +
      " Z";
    const op = series.filter((p) => p.oracle !== null);
    const oracle = op.length > 1 ? line(op.map((p) => [x(p.t), y(p.oracle!)])) : null;
    return { x, y, shadow, band, oracle, lo, hi };
  }, [series]);

  if (!g)
    return <p className="text-[13px] text-muted">Not enough recorded minutes for a chart yet.</p>;
  const h = hover !== null ? series[hover] : null;
  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full"
        role="img"
        aria-label="Shadow price band against the oracle price"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          let best = 0;
          let bd = Infinity;
          series.forEach((p, i) => {
            const d = Math.abs(g.x(p.t) - px);
            if (d < bd) {
              bd = d;
              best = i;
            }
          });
          setHover(best);
        }}
      >
        <defs>
          <linearGradient id="band-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#7350FF" stopOpacity=".16" />
            <stop offset="1" stopColor="#7350FF" stopOpacity=".06" />
          </linearGradient>
        </defs>
        <path d={g.band} fill="url(#band-fill)" />
        {g.oracle && (
          <path
            d={g.oracle}
            fill="none"
            stroke="#0c0c0c"
            strokeWidth="1.5"
            strokeDasharray="5 4"
            opacity=".7"
          />
        )}
        <motion.path
          d={g.shadow}
          fill="none"
          stroke="#7350FF"
          strokeWidth="2"
          initial={reduce ? false : { pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 1.1, ease: [0.44, 0, 0.56, 1] }}
        />
        {h && (
          <g>
            <line x1={g.x(h.t)} x2={g.x(h.t)} y1={PAD.t} y2={H - PAD.b} stroke="#dfe1e7" />
            <circle cx={g.x(h.t)} cy={g.y(h.shadow)} r="4" fill="#7350FF" />
          </g>
        )}
        <text x={PAD.l} y={H - 6} className="fill-muted text-[10px]">
          {new Date(series[0]!.t).toISOString().slice(5, 16).replace("T", " ")} UTC
        </text>
        <text x={W - PAD.r} y={H - 6} textAnchor="end" className="fill-muted text-[10px]">
          {new Date(series[series.length - 1]!.t).toISOString().slice(5, 16).replace("T", " ")} UTC
        </text>
      </svg>
      <div className="mt-2 flex flex-wrap items-center gap-4 text-[12px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 bg-primary" /> Shadow
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-4 rounded-[2px] bg-primary/15" /> Band (10th–90th)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 border-t-[1.5px] border-dashed border-ink/70" /> Oracle
        </span>
        {h && (
          <span className="t-num ml-auto text-ink">
            {new Date(h.t).toISOString().slice(11, 16)} UTC · shadow {fmtUsd(h.shadow)}
            {h.oracle !== null ? ` · oracle ${fmtUsd(h.oracle)}` : ""}
          </span>
        )}
      </div>
    </div>
  );
}
