"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { APP_BUTTON, APP_BUTTON_BASE } from "@/components/ui/button-styles";
import { cn } from "@/lib/cn";
import type { Timeline } from "@/lib/calledshot/load";

const W = 960;
const H = 320;
const PAD = { l: 12, r: 64, t: 28, b: 26 };

/** Line colours by market (protocol first): Jupiter ink, Kamino markets in muted greys. */
const ORACLE_STYLE: Record<string, { stroke: string; dash?: string }> = {
  jupiter: { stroke: "var(--color-ink)" },
  kamino: { stroke: "var(--color-muted)", dash: "5 4" },
};

export interface ChartMarks {
  /** Unix ms. */
  cutoff: number | null;
  t1: number | null;
  /** Forecast called at the cut-off. */
  forecast: { price: number; low: number; high: number } | null;
  /** First print time (unix ms) per market key. */
  prints: Record<string, number>;
}

const fmtTime = (t: number, tz: string) =>
  new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(t));

const usd = (v: number | null | undefined) =>
  v === null || v === undefined ? "—" : `$${v.toFixed(2)}`;

/**
 * The reopen on a minute timeline: the shadow price and its band against each lending market's
 * oracle (per share), the price called at the cut-off, and a scrubber. Played back, the oracle line
 * holds flat until the reopen and then snaps onto the shadow line.
 */
export function ReopenChart({ timeline, marks }: { timeline: Timeline; marks: ChartMarks }) {
  const reduce = useReducedMotion();
  const pts = timeline.points;
  const n = pts.length;
  const [i, setI] = useState(Math.max(0, n - 1));
  const [playing, setPlaying] = useState(false);
  const raf = useRef<number | null>(null);

  const g = useMemo(() => {
    if (n < 2) return null;
    const vals: number[] = [];
    for (const p of pts) {
      if (p.low !== null) vals.push(p.low);
      if (p.high !== null) vals.push(p.high);
      if (p.shadow !== null) vals.push(p.shadow);
      vals.push(...Object.values(p.oracle));
    }
    if (marks.forecast) vals.push(marks.forecast.low, marks.forecast.high);
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    const pad = (hi - lo) * 0.14 || hi * 0.002;
    lo -= pad;
    hi += pad;
    const t0 = pts[0]!.t;
    const tN = pts[n - 1]!.t;
    const x = (t: number) => PAD.l + ((t - t0) / Math.max(1, tN - t0)) * (W - PAD.l - PAD.r);
    const y = (v: number) => PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
    const path = (xy: Array<[number, number]>) =>
      xy.map(([a, b], k) => `${k ? "L" : "M"}${a.toFixed(1)},${b.toFixed(1)}`).join("");
    const sp = pts.filter((p) => p.shadow !== null);
    const shadow = path(sp.map((p) => [x(p.t), y(p.shadow!)]));
    const bp = pts.filter((p) => p.low !== null && p.high !== null);
    const band =
      bp.length > 1
        ? path(bp.map((p) => [x(p.t), y(p.high!)])) +
          [...bp]
            .reverse()
            .map((p) => `L${x(p.t).toFixed(1)},${y(p.low!).toFixed(1)}`)
            .join("") +
          "Z"
        : null;
    // Oracle lines are step functions: a held price is flat until the next reading.
    const oracles = timeline.markets.map((m) => {
      const op = pts.filter((p) => p.oracle[m.key] !== undefined);
      const d = op
        .map((p, k) => {
          const xx = x(p.t);
          const yy = y(p.oracle[m.key]!);
          return k ? `H${xx.toFixed(1)}V${yy.toFixed(1)}` : `M${xx.toFixed(1)},${yy.toFixed(1)}`;
        })
        .join("");
      return { ...m, d };
    });
    const ticks: number[] = [];
    const step = (hi - lo) / 4;
    for (let k = 1; k < 4; k++) ticks.push(lo + step * k);
    return { x, y, shadow, band, oracles, ticks, t0, tN };
  }, [pts, n, timeline.markets, marks.forecast]);

  const stop = useCallback(() => {
    if (raf.current !== null) cancelAnimationFrame(raf.current);
    raf.current = null;
    setPlaying(false);
  }, []);
  useEffect(() => stop, [stop]);

  const printIdx = useMemo(() => {
    const out: Record<string, number> = {};
    for (const [k, t] of Object.entries(marks.prints)) {
      const idx = pts.findIndex((p) => p.t >= t);
      if (idx >= 0) out[k] = idx;
    }
    return out;
  }, [marks.prints, pts]);

  const play = () => {
    if (playing) return stop();
    if (reduce) {
      setI(n - 1);
      return;
    }
    // Start at the cut-off (or the start) when replaying from the end.
    const cutIdx = marks.cutoff
      ? Math.max(
          0,
          pts.findIndex((p) => p.t >= marks.cutoff!),
        )
      : 0;
    let start = i >= n - 1 ? cutIdx : i;
    const firstPrint = Math.min(...Object.values(printIdx), Infinity);
    const msPerPoint = Math.max(12, Math.min(60, 9000 / Math.max(1, n - start)));
    let last = performance.now();
    let hold = 0;
    setPlaying(true);
    const tick = (now: number) => {
      const dt = now - last;
      last = now;
      if (hold > 0) {
        hold -= dt;
      } else {
        // Ease into the reopen: the last few minutes before the first print run at a third of the
        // speed, so the eye is on the oracle line when it moves (the lead beat of the sequence).
        const near = firstPrint - start;
        const steps = dt / (near > 0 && near < 12 ? msPerPoint * 3 : msPerPoint);
        const nextI = Math.min(n - 1, start + steps);
        // Hold briefly just after the first print so the snap registers.
        if (start < firstPrint && nextI >= firstPrint) hold = 900;
        start = nextI;
        setI(Math.round(start));
      }
      if (start >= n - 1) {
        raf.current = null;
        setPlaying(false);
        return;
      }
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  };

  if (!g)
    return (
      <p className="text-[13px] text-muted">
        Not enough recorded minutes for this window yet. The recorder ticks every minute through the
        freeze.
      </p>
    );

  const p = pts[Math.min(i, n - 1)]!;
  const cx = g.x(p.t);
  const ref = timeline.markets[0];
  const refPrice = ref ? (p.oracle[ref.key] ?? null) : null;
  const gap = refPrice !== null && p.shadow !== null ? (p.shadow / refPrice - 1) * 100 : null;
  const snapped = Object.entries(printIdx).filter(([, idx]) => i >= idx);

  return (
    <div className="flex flex-col gap-4" data-testid="reopen-chart">
      <div className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4" aria-live="polite">
        <Readout
          label="Time"
          value={fmtTime(p.t, "America/New_York") + " ET"}
          sub={fmtTime(p.t, "Asia/Kolkata") + " IST"}
        />
        <Readout
          label="Shadow price"
          value={usd(p.shadow)}
          sub={p.low !== null ? `${usd(p.low)} – ${usd(p.high)}` : "band —"}
        />
        {timeline.markets.slice(0, 1).map((m) => (
          <Readout
            key={m.key}
            label={`${m.label} oracle`}
            value={usd(p.oracle[m.key])}
            sub={snapped.some(([k]) => k === m.key) ? "printing" : "frozen"}
          />
        ))}
        <Readout
          label="Gap"
          value={gap === null ? "—" : `${gap >= 0 ? "+" : ""}${gap.toFixed(2)}%`}
          sub="shadow vs oracle"
        />
      </div>

      <div className="relative">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full touch-none select-none"
          role="img"
          aria-label={`${timeline.asset}: shadow price against each lending oracle around the reopen`}
          onPointerDown={(e) => {
            stop();
            const r = e.currentTarget.getBoundingClientRect();
            const move = (clientX: number) => {
              const px = ((clientX - r.left) / r.width) * W;
              const t = g.t0 + ((px - PAD.l) / (W - PAD.l - PAD.r)) * (g.tN - g.t0);
              let best = 0;
              for (let k = 0; k < n; k++) if (pts[k]!.t <= t) best = k;
              setI(best);
            };
            move(e.clientX);
            const onMove = (ev: PointerEvent) => move(ev.clientX);
            const onUp = () => {
              window.removeEventListener("pointermove", onMove);
              window.removeEventListener("pointerup", onUp);
            };
            window.addEventListener("pointermove", onMove);
            window.addEventListener("pointerup", onUp);
          }}
        >
          <defs>
            <clipPath id="uf-past">
              <rect x={0} y={0} width={cx} height={H} />
            </clipPath>
          </defs>
          {g.ticks.map((v) => (
            <g key={v}>
              <line
                x1={PAD.l}
                x2={W - PAD.r}
                y1={g.y(v)}
                y2={g.y(v)}
                stroke="var(--color-line-2)"
                strokeWidth={1}
              />
              <text
                x={W - PAD.r + 8}
                y={g.y(v) + 4}
                className="t-num"
                fontSize={11}
                fill="var(--color-muted)"
              >
                {v.toFixed(v > 100 ? 1 : 2)}
              </text>
            </g>
          ))}

          {/* Forecast: the price called at the cut-off, held to the right edge. */}
          {marks.forecast && marks.cutoff && (
            <g>
              <rect
                x={g.x(Math.max(g.t0, marks.cutoff))}
                width={Math.max(0, W - PAD.r - g.x(Math.max(g.t0, marks.cutoff)))}
                y={g.y(marks.forecast.high)}
                height={Math.max(1, g.y(marks.forecast.low) - g.y(marks.forecast.high))}
                fill="var(--color-primary)"
                opacity={0.08}
              />
              <line
                x1={g.x(Math.max(g.t0, marks.cutoff))}
                x2={W - PAD.r}
                y1={g.y(marks.forecast.price)}
                y2={g.y(marks.forecast.price)}
                stroke="var(--color-primary)"
                strokeWidth={1.5}
                strokeDasharray="2 4"
              />
              <text
                x={W - PAD.r + 8}
                y={g.y(marks.forecast.price) + 4}
                className="t-num"
                fontSize={11}
                fontWeight={600}
                fill="var(--color-primary)"
              >
                {marks.forecast.price.toFixed(2)}
              </text>
            </g>
          )}

          {/* Ghost of the whole window, then the played part on top. */}
          <g opacity={0.18}>
            {g.band && <path d={g.band} fill="var(--color-primary)" opacity={0.5} />}
            <path d={g.shadow} fill="none" stroke="var(--color-primary)" strokeWidth={2} />
            {g.oracles.map((o) => (
              <path
                key={o.key}
                d={o.d}
                fill="none"
                stroke={ORACLE_STYLE[o.protocol]!.stroke}
                strokeWidth={1.75}
                strokeDasharray={ORACLE_STYLE[o.protocol]!.dash}
              />
            ))}
          </g>
          <g clipPath="url(#uf-past)">
            {g.band && <path d={g.band} fill="var(--color-primary)" opacity={0.14} />}
            <path
              d={g.shadow}
              fill="none"
              stroke="var(--color-primary)"
              strokeWidth={2.25}
              strokeLinejoin="round"
            />
            {g.oracles.map((o) => (
              <path
                key={o.key}
                d={o.d}
                fill="none"
                stroke={ORACLE_STYLE[o.protocol]!.stroke}
                strokeWidth={2}
                strokeDasharray={ORACLE_STYLE[o.protocol]!.dash}
                strokeLinejoin="round"
              />
            ))}
          </g>

          <Marker
            x={marks.cutoff ? g.x(marks.cutoff) : null}
            label="Forecast frozen"
            min={g.t0}
            max={g.tN}
            t={marks.cutoff}
          />
          <Marker
            x={marks.t1 ? g.x(marks.t1) : null}
            label="Reopen"
            min={g.t0}
            max={g.tN}
            t={marks.t1}
          />

          {/* The snap: a ring where each market's first print lands, once the cursor passes it. */}
          <AnimatePresence>
            {snapped.map(([k, idx]) => {
              const pp = pts[idx]!;
              const v = pp.oracle[k];
              if (v === undefined) return null;
              return (
                <motion.circle
                  key={k}
                  cx={g.x(pp.t)}
                  cy={g.y(v)}
                  r={6}
                  fill="none"
                  stroke="var(--color-primary)"
                  strokeWidth={1.5}
                  initial={reduce ? false : { scale: 0.4, opacity: 0.9 }}
                  animate={{ scale: reduce ? 1 : [0.4, 2.2, 1], opacity: [0.9, 0.25, 0.9] }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
                  style={{ transformBox: "fill-box", transformOrigin: "center" }}
                />
              );
            })}
          </AnimatePresence>

          <line
            x1={cx}
            x2={cx}
            y1={PAD.t - 6}
            y2={H - PAD.b}
            stroke="var(--color-ink)"
            strokeWidth={1}
            opacity={0.5}
          />
          {p.shadow !== null && (
            <circle
              cx={cx}
              cy={g.y(p.shadow)}
              r={4}
              fill="var(--color-primary)"
              stroke="var(--color-white)"
              strokeWidth={1.5}
            />
          )}
          {timeline.markets.map((m) =>
            p.oracle[m.key] !== undefined ? (
              <circle
                key={m.key}
                cx={cx}
                cy={g.y(p.oracle[m.key]!)}
                r={3.5}
                fill={ORACLE_STYLE[m.protocol]!.stroke}
                stroke="var(--color-white)"
                strokeWidth={1.5}
              />
            ) : null,
          )}
          <text x={PAD.l} y={H - 6} className="t-num" fontSize={11} fill="var(--color-muted)">
            {fmtTime(g.t0, "America/New_York")} ET
          </text>
          <text
            x={W - PAD.r}
            y={H - 6}
            textAnchor="end"
            className="t-num"
            fontSize={11}
            fill="var(--color-muted)"
          >
            {fmtTime(g.tN, "America/New_York")} ET
          </text>
        </svg>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={play}
          className={cn(
            APP_BUTTON_BASE,
            APP_BUTTON.primary,
            "h-9 rounded-[12px] px-4 text-[13px] active:scale-[0.97]",
          )}
          data-testid="play-reopen"
        >
          {playing
            ? "Pause"
            : i >= n - 1 && marks.t1 !== null
              ? "Replay the reopen"
              : i >= n - 1
                ? "Replay"
                : "Play"}
        </button>
        <input
          type="range"
          min={0}
          max={n - 1}
          value={i}
          onChange={(e) => {
            stop();
            setI(Number(e.target.value));
          }}
          aria-label="Scrub the timeline minute by minute"
          className="h-9 min-w-[200px] flex-1 accent-[var(--color-primary)]"
          data-testid="scrubber"
        />
        <Legend timeline={timeline} hasForecast={!!marks.forecast} />
      </div>
    </div>
  );
}

function Readout({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[12px] text-muted">{label}</div>
      <div className="t-num truncate text-[20px] leading-7 font-medium tracking-[-0.01em] text-ink tabular-nums">
        {value}
      </div>
      <div className="t-num truncate text-[12px] text-muted">{sub}</div>
    </div>
  );
}

function Marker({
  x,
  label,
  t,
  min,
  max,
}: {
  x: number | null;
  label: string;
  t: number | null;
  min: number;
  max: number;
}) {
  if (x === null || t === null || t < min || t > max) return null;
  return (
    <g>
      <line
        x1={x}
        x2={x}
        y1={PAD.t - 4}
        y2={H - PAD.b}
        stroke="var(--color-primary)"
        strokeWidth={1}
        strokeDasharray="3 3"
        opacity={0.7}
      />
      <text x={x + 5} y={PAD.t - 10} fontSize={11} fontWeight={500} fill="var(--color-primary-2)">
        {label}
      </text>
    </g>
  );
}

function Legend({ timeline, hasForecast }: { timeline: Timeline; hasForecast: boolean }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-body">
      <li className="flex items-center gap-1.5">
        <span className="h-[2px] w-4 rounded bg-primary" /> Shadow price + band
      </li>
      {hasForecast && (
        <li className="flex items-center gap-1.5">
          <span className="h-0 w-4 border-t-[1.5px] border-dotted border-primary" /> Called at
          cut-off
        </li>
      )}
      {timeline.markets.map((m) => (
        <li key={m.key} className="flex items-center gap-1.5">
          <span
            className={cn(
              "h-0 w-4 border-t-2",
              m.protocol === "kamino" ? "border-dashed border-muted" : "border-ink",
            )}
          />
          {m.label} oracle
        </li>
      ))}
    </ul>
  );
}
