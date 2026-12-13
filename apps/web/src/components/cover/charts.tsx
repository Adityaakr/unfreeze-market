"use client";

import { motion, useReducedMotion } from "motion/react";
import { useId, useState } from "react";
import { fmtPct, fmtUsd } from "@/lib/format";
import type { GapBin } from "@/lib/cover/types";

const W = 640;
const H = 220;
const PAD = { l: 44, r: 12, t: 14, b: 30 };

/** Payout of the put spread against the Monday drop: flat to K, linear across W, capped at N × W. */
export function PayoutCurve({
  curve,
  strike,
  width,
  notional,
}: {
  curve: { drop: number; payout: number }[];
  strike: number;
  width: number;
  notional: number;
}) {
  const reduce = useReducedMotion();
  const gid = useId().replace(/:/g, "");
  const [hover, setHover] = useState<number | null>(null);
  if (curve.length < 2) return null;
  const maxDrop = curve[curve.length - 1]!.drop;
  const maxPay = Math.max(notional * width, 1);
  const x = (d: number) => PAD.l + (d / maxDrop) * (W - PAD.l - PAD.r);
  const y = (p: number) => PAD.t + (1 - p / (maxPay * 1.08)) * (H - PAD.t - PAD.b);
  const path = curve
    .map((p, i) => `${i ? "L" : "M"}${x(p.drop).toFixed(1)},${y(p.payout).toFixed(1)}`)
    .join(" ");
  const area = `${path} L${x(maxDrop).toFixed(1)},${y(0).toFixed(1)} L${x(0).toFixed(1)},${y(0).toFixed(1)} Z`;
  const h = hover !== null ? curve[hover] : null;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * maxDrop);
  return (
    <div data-testid="payout-curve">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full"
        role="img"
        aria-label={`Payout curve: zero up to a ${(strike * 100).toFixed(1)}% drop, rising to ${fmtUsd(maxPay, 0)} at ${((strike + width) * 100).toFixed(1)}%`}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          const d = ((px - PAD.l) / (W - PAD.l - PAD.r)) * maxDrop;
          let best = 0;
          curve.forEach((p, i) => {
            if (Math.abs(p.drop - d) < Math.abs(curve[best]!.drop - d)) best = i;
          });
          setHover(best);
        }}
      >
        <defs>
          <linearGradient id={`payout-fill-${gid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: "var(--color-primary)", stopOpacity: 0.32 }} />
            <stop offset="1" style={{ stopColor: "var(--color-primary)", stopOpacity: 0 }} />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line
              x1={PAD.l}
              x2={W - PAD.r}
              y1={y(maxPay * f)}
              y2={y(maxPay * f)}
              style={{ stroke: "var(--color-line)" }}
              strokeDasharray={f ? "3 4" : undefined}
            />
            <text
              x={PAD.l - 6}
              y={y(maxPay * f) + 3}
              textAnchor="end"
              className="fill-muted text-[10px]"
            >
              {fmtUsd(maxPay * f, 0)}
            </text>
          </g>
        ))}
        <rect
          x={x(strike)}
          y={PAD.t}
          width={Math.max(0, x(strike + width) - x(strike))}
          height={H - PAD.t - PAD.b}
          style={{ fill: "var(--color-primary)", fillOpacity: 0.06 }}
        />
        <path d={area} fill={`url(#payout-fill-${gid})`} />
        <motion.path
          d={path}
          fill="none"
          style={{ stroke: "var(--color-primary-2)" }}
          strokeWidth="2.25"
          strokeLinejoin="round"
          initial={reduce ? false : { pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 0.9, ease: [0.44, 0, 0.56, 1] }}
          key={`${strike}:${width}:${notional}`}
        />
        <line
          x1={x(strike)}
          x2={x(strike)}
          y1={PAD.t}
          y2={H - PAD.b}
          style={{ stroke: "var(--color-ice)" }}
          strokeDasharray="4 3"
          opacity=".7"
        />
        <text x={x(strike) + 4} y={PAD.t + 10} className="fill-ice text-[10px]">
          K {(strike * 100).toFixed(1)}%
        </text>
        <line
          x1={x(strike + width)}
          x2={x(strike + width)}
          y1={PAD.t}
          y2={H - PAD.b}
          style={{ stroke: "var(--color-primary)" }}
          strokeDasharray="4 3"
          opacity=".7"
        />
        <text x={x(strike + width) + 4} y={PAD.t + 10} className="fill-primary-2 text-[10px]">
          K+W {((strike + width) * 100).toFixed(1)}%
        </text>
        {ticks.map((d) => (
          <text key={d} x={x(d)} y={H - 10} textAnchor="middle" className="fill-muted text-[10px]">
            {d > 0 ? "−" : ""}
            {(d * 100).toFixed(0)}%
          </text>
        ))}
        {h && (
          <g>
            <line
              x1={x(h.drop)}
              x2={x(h.drop)}
              y1={PAD.t}
              y2={H - PAD.b}
              style={{ stroke: "var(--color-line)" }}
            />
            <circle
              cx={x(h.drop)}
              cy={y(h.payout)}
              r="4"
              style={{ fill: "var(--color-primary-2)" }}
            />
          </g>
        )}
      </svg>
      <div className="t-num mt-1 flex justify-between text-[12px] text-muted">
        <span>Monday open vs Friday reference close</span>
        <span className="text-ink">
          {h
            ? `drop ${(h.drop * 100).toFixed(1)}% → pays ${fmtUsd(h.payout)}`
            : `max payout ${fmtUsd(maxPay)}`}
        </span>
      </div>
    </div>
  );
}

/** Histogram of Friday-close to Monday-open moves; the strike is marked and the paying tail filled. */
export function GapHistogram({ bins, strike, n }: { bins: GapBin[]; strike: number; n: number }) {
  const reduce = useReducedMotion();
  const [hover, setHover] = useState<number | null>(null);
  if (!bins.length) return null;
  const lo = bins[0]!.from;
  const hi = bins[bins.length - 1]!.to;
  const maxC = Math.max(...bins.map((b) => b.count), 1);
  const x = (v: number) => PAD.l + ((v - lo) / (hi - lo)) * (W - PAD.l - PAD.r);
  const y = (c: number) => PAD.t + (1 - c / maxC) * (H - PAD.t - PAD.b);
  const kx = -strike;
  const tail = bins.filter((b) => b.to <= kx + 1e-9).reduce((s, b) => s + b.count, 0);
  const hb = hover !== null ? bins[hover] : null;
  return (
    <div data-testid="gap-histogram">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full"
        role="img"
        aria-label={`Distribution of ${n} weekend gaps with the strike at −${(strike * 100).toFixed(1)}%`}
        onMouseLeave={() => setHover(null)}
      >
        <line
          x1={PAD.l}
          x2={W - PAD.r}
          y1={y(0)}
          y2={y(0)}
          style={{ stroke: "var(--color-line)" }}
        />
        {bins.map((b, i) => {
          const pays = b.to <= kx + 1e-9;
          const bw = x(b.to) - x(b.from) - 1;
          return (
            <motion.rect
              key={b.from}
              x={x(b.from) + 0.5}
              width={Math.max(1, bw)}
              initial={reduce ? false : { y: y(0), height: 0 }}
              animate={{ y: y(b.count), height: Math.max(0, y(0) - y(b.count)) }}
              transition={{
                duration: 0.6,
                delay: reduce ? 0 : i * 0.008,
                ease: [0.44, 0, 0.56, 1],
              }}
              rx="2"
              style={{
                fill: pays
                  ? "var(--color-primary)"
                  : hover === i
                    ? "var(--color-ice)"
                    : "var(--color-sky)",
                fillOpacity: pays || hover === i ? 1 : 0.32,
              }}
              onMouseEnter={() => setHover(i)}
            />
          );
        })}
        {kx >= lo && (
          <g>
            <line
              x1={x(kx)}
              x2={x(kx)}
              y1={PAD.t - 4}
              y2={y(0)}
              style={{ stroke: "var(--color-ice)" }}
              strokeWidth="1.5"
              strokeDasharray="4 3"
            />
            <text x={x(kx) - 4} y={PAD.t + 6} textAnchor="end" className="fill-ice text-[10px]">
              strike −{(strike * 100).toFixed(1)}%
            </text>
          </g>
        )}
        {[-0.12, -0.06, 0, 0.06, 0.12].map((v) => (
          <text key={v} x={x(v)} y={H - 10} textAnchor="middle" className="fill-muted text-[10px]">
            {v > 0 ? "+" : ""}
            {(v * 100).toFixed(0)}%
          </text>
        ))}
        <text x={PAD.l - 6} y={y(maxC) + 3} textAnchor="end" className="fill-muted text-[10px]">
          {maxC}
        </text>
      </svg>
      <div className="t-num mt-1 flex flex-wrap justify-between gap-2 text-[12px] text-muted">
        <span>
          {tail} of {n} weekends ({fmtPct(n ? tail / n : null, 1, false)}) reopened past the strike
        </span>
        <span className="text-ink">
          {hb
            ? `${(hb.from * 100).toFixed(1)}% to ${(hb.to * 100).toFixed(1)}%: ${hb.count} weekends`
            : "edge bins hold the tails"}
        </span>
      </div>
    </div>
  );
}
