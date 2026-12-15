// The track record again, with the perps the live price is built from. Rules fixed before the run:
// docs/results-protocol.md. Rows, frozen prices and first prints come from track-record.json; this
// script rebuilds the forecast with perp candles read from the exchanges and scores it.
//
// Run: node --env-file-if-exists=apps/web/.env.local research/scripts/perp-record.ts
//      (CoinGecko key only when the pool-candle cache is empty)
//      ... perp-record.ts check     recompute every headline from the committed rows, no network
// Output: research/out/perp-record.json, apps/web/src/data/perp-record.json (compact)
import {
  bandFromErrors,
  beatRate,
  crpsEnsemble,
  inBand,
  medianOf,
  passVerdict,
  PASS_BAR,
  sortedAsc,
} from "../../packages/engine/src/track.ts";
import { asset } from "../lib/assets.ts";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { isoUtc, addDays, HOUR, nyToUtc } from "../lib/time.ts";
import { KAMINO_MARKETS, reserveHistory } from "../lib/kamino.ts";
import { closeAt, dailyVolumeUsd, loadNasdaqFutures, loadPerps } from "../lib/perps.ts";
import { loadPools, loadPoolSeries } from "../lib/pools.ts";
import { readOut, REPO_DIR, roundDeep, scriptPath, writeOut } from "../lib/common.ts";
import { mean, weightedQuantile } from "../lib/stats.ts";

const SCRIPT = scriptPath(import.meta.url);
const LAST_CLOSE = "2026-12-04"; // the 14 Dec weekend is the live result, not history
const MIN_PRIOR = 100;
const MIN_GROUP = 30; // a shrink group with fewer earlier rows uses the pooled fit
const PERP_CAP = 20_000_000;
const MAX_AGE_H = 3;
const THRESHOLDS = [0.5, 1, 2, 3];
const DRAWS = 10_000;

type Horizon = "cutoff" | "preopen";
type ModelId = "M1" | "M2" | "M3" | "M4";
const HORIZONS: Horizon[] = ["cutoff", "preopen"];
const MODELS: ModelId[] = ["M1", "M2", "M3", "M4"];

interface Row {
  ticker: string;
  close: string;
  open: string;
  y: number;
  sigma: number;
  /**
   * Kamino's hourly value labelled 09:00 ET over the frozen price (second judge). The sample minute
   * drifts between hours, so some of these were read before the 09:30 open: see `tenOClockCheck`.
   */
  y10: number | null;
  /** official open / Friday close, dividend-adjusted (third judge, added after the first run) */
  yOpen: number;
  depositsUsd: number | null;
  perps: Record<Horizon, number>;
  /** stock's beta to QQQ times the Nasdaq futures log move since the close */
  fut: Record<Horizon, number | null>;
  f: Record<Horizon, Record<ModelId, number | null>>;
  alarm: { hoursBeforeOpen: number; up: boolean } | null;
}

// ---------------------------------------------------------------- building the forecasts

interface Source {
  weight: number;
  perp: boolean;
  anchor: number;
  at: (endMs: number) => number | null;
}

/** Weighted median of each source's own move since the Friday close. */
function venueMedian(sources: Source[], endMs: number): { f: number; perps: number } | null {
  const xs: number[] = [];
  const ws: number[] = [];
  let perps = 0;
  for (const s of sources) {
    const p = s.at(endMs);
    if (p === null) continue;
    const r = p / s.anchor;
    if (Math.abs(Math.log(r)) > 0.5) continue; // a unit change, not a price
    xs.push(r);
    ws.push(s.weight);
    if (s.perp) perps++;
  }
  return xs.length ? { f: weightedQuantile(xs, ws, 0.5), perps } : null;
}

function closeHour(date: string): number {
  const md = date.slice(5);
  if (md === "12-24" || md === "07-03") return 13;
  const y = Number(date.slice(0, 4));
  const nov1 = new Date(Date.UTC(y, 10, 1)).getUTCDay();
  const thanksgiving = 1 + ((4 - nov1 + 7) % 7) + 21;
  return date === `${y}-11-${String(thanksgiving + 1).padStart(2, "0")}` ? 13 : 16;
}

const RESERVE: Record<string, string> = {
  NVDA: "7B66Az3tJhAo4bLkX8PzTixQ9ZGyHkkjxfVLhF26sP5q",
  TSLA: "5iTiczqgUegqA3PpoNpotizMbY9n1sRWr3oL6igKvWuf",
  SPY: "UvXjBuC7YZYaGB9Rn1PpBD1GySmjzunXgE8Zev9ua8d",
  QQQ: "2jerdAXR8r2B6z3P7P6VgSiePQX7wqcpbEqdDbm8mgeB",
  GOOGL: "4wg6rEkGgHaEuxMduP46C1xFZ24Lnp5YgdNkZAHxFzsN",
  AAPL: "CKJbqakbPGyhziowm19LPYz636UszuezfkitmpRtcLSH",
  MSTR: "Cwy2WJoswCMyfPtWTrmiaDLXC3phz3qwr1TaT4kaSAyD",
  HOOD: "4UBJu5Xp1aziV9frBQBhc1RnKrgXHAWHYejQytkYr8gq",
  CRCL: "57qagnQFuWw1seEqi6Z5JBvkm5xH5svdmq9dtqxG1rYy",
  META: "AJPrye7NZGex2rUZhRwiAPJYxai1Ptb7DNWR3yYjtk3G",
};

/** The NVDAx loan that Kamino liquidated at the 9 Nov 2026 open (docs/research.md). */
const LOAN = { prefix: "H3PyTc8j", ticker: "NVDA", close: "2026-11-06", event: "E1" };
/** Hourly [UTC time, M2 over the frozen price] for that weekend, Friday 20:00 to Monday 09:00 ET. */
let loanPath: Array<[string, number]> = [];

async function build(): Promise<Row[]> {
  const track = readOut<{ rows: Array<Array<string | number | null>> }>("track-record.json");
  const gaps = readOut<{
    stocks: Record<string, { gaps: Array<[string, string, string, number]> }>;
  }>("gaps.json");
  const qqq = new Map(gaps.stocks.QQQ!.gaps.map((g) => [g[0], g[3]]));
  const endMs = Date.parse("2026-12-08T00:00:00Z");
  const nq = await loadNasdaqFutures(Date.parse("2025-07-01T00:00:00Z"), endMs);
  const rows: Row[] = [];
  for (const ticker of Object.keys(RESERVE)) {
    const a = asset(ticker);
    const mine = track.rows.filter(
      (r) => r[0] === ticker && r[1] === "xstocks" && String(r[2]) <= LAST_CLOSE,
    );
    const openOf = new Map(gaps.stocks[ticker]!.gaps.map((g) => [g[0], g[1]]));
    const perps = await loadPerps(ticker, endMs);
    const pools = await loadPools(a);
    const series = await loadPoolSeries(a, pools, "hour", nyToUtc("2025-07-03", 12), endMs);
    const reserve = new Map<number, { price: number; tvl: number }>();
    for (let m = new Date("2025-06-01T00:00:00Z"); m.getTime() < endMs;) {
      const next = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1));
      for (const p of await reserveHistory(
        KAMINO_MARKETS.xstocks.market,
        RESERVE[ticker]!,
        m.toISOString(),
        next.toISOString(),
      ))
        reserve.set(Math.floor(Date.parse(p.t) / HOUR) * HOUR, {
          price: p.price,
          tvl: p.depositTvl,
        });
      m = next;
    }
    for (const r of mine) {
      const close = String(r[2]);
      const open = openOf.get(close)!;
      const tClose = nyToUtc(close, closeHour(close));
      const at: Record<Horizon, number> = {
        cutoff: nyToUtc(addDays(open, -1), 19),
        preopen: nyToUtc(open, 9),
      };
      const sources: Source[] = [];
      for (const v of perps) {
        const anchor = closeAt(v.candles, tClose, 1);
        const vol = dailyVolumeUsd(v.candles, tClose);
        if (anchor && vol)
          sources.push({
            weight: Math.min(vol, PERP_CAP),
            perp: true,
            anchor,
            at: (t) => closeAt(v.candles, t, MAX_AGE_H),
          });
      }
      for (const s of series) {
        const px = (t: number, age: number) => {
          for (let k = 1; k <= age + 1; k++) {
            const c = s.close.get(t / 1000 - k * 3600);
            if (c) return c;
          }
          return null;
        };
        const anchor = px(tClose, 2);
        if (anchor)
          sources.push({
            weight: s.pool.weight,
            perp: false,
            anchor,
            at: (t) => px(t, MAX_AGE_H),
          });
      }
      const m2 = {
        cutoff: venueMedian(sources, at.cutoff),
        preopen: venueMedian(sources, at.preopen),
      };
      // beta to QQQ from earlier weekend gaps, through the origin
      let sxy = 0;
      let sxx = 0;
      for (const g of gaps.stocks[ticker]!.gaps) {
        const q = qqq.get(g[0]);
        if (g[0] < close && g[2] !== "H" && q !== undefined) {
          sxy += g[3] * q;
          sxx += q * q;
        }
      }
      const beta = sxx > 0 ? sxy / sxx : 1;
      const nq0 = closeAt(nq, tClose, 1);
      const fut = (t: number) => {
        const p = closeAt(nq, t, MAX_AGE_H);
        return p && nq0 ? beta * Math.log(p / nq0) : null;
      };
      // alarm: M2 at least 1% away for two hours in a row after Friday 20:00 ET
      let alarm: Row["alarm"] = null;
      const t2 = nyToUtc(open, 9, 30);
      let prev = 0;
      for (let t = nyToUtc(close, 20); t <= at.preopen && !alarm; t += HOUR) {
        const g = venueMedian(sources, t);
        const s = g && Math.abs(g.f - 1) >= 0.01 ? Math.sign(g.f - 1) : 0;
        if (s !== 0 && s === prev) alarm = { hoursBeforeOpen: (t2 - t) / HOUR, up: s > 0 };
        prev = s;
      }
      if (ticker === LOAN.ticker && close === LOAN.close)
        for (let t = nyToUtc(close, 20); t <= at.preopen; t += HOUR) {
          const g = venueMedian(sources, t);
          if (g) loanPath.push([isoUtc(t), g.f]);
        }
      const sat = reserve.get(nyToUtc(addDays(close, 1), 12));
      const ten = reserve.get(nyToUtc(open, 9));
      rows.push({
        ticker,
        close,
        open,
        y: Number(r[4]),
        sigma: Number(r[11]),
        y10: ten && sat && ten.price > 0 ? ten.price / sat.price : null,
        yOpen: Number(r[12]),
        depositsUsd: sat && sat.tvl > 0 ? sat.tvl : null,
        perps: { cutoff: m2.cutoff?.perps ?? 0, preopen: m2.preopen?.perps ?? 0 },
        fut: { cutoff: fut(at.cutoff), preopen: fut(at.preopen) },
        f: {
          cutoff: { M1: num(r[5]), M2: m2.cutoff?.f ?? null, M3: null, M4: null },
          preopen: { M1: num(r[6]), M2: m2.preopen?.f ?? null, M3: null, M4: null },
        },
        alarm,
      });
    }
    console.log(
      `${ticker}: ${mine.length} weekends, perps ${perps.map((p) => p.venue).join(", ")}`,
    );
  }
  rows.sort((p, q) => p.close.localeCompare(q.close) || p.ticker.localeCompare(q.ticker));
  return rows;
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

// ---------------------------------------------------------------- walk-forward fits

/** Least absolute error slope through the origin: the weighted median of y/x with weights |x|. */
function lad1(xs: number[], ys: number[]): number {
  const keep = xs.map((x, i) => [x, ys[i]!] as const).filter(([x]) => Math.abs(x) > 1e-9);
  return keep.length
    ? weightedQuantile(
        keep.map(([x, y]) => y / x),
        keep.map(([x]) => Math.abs(x)),
        0.5,
      )
    : 1;
}

/** Two-slope least absolute error through the origin, by reweighted least squares. */
function lad2(a: number[], b: number[], y: number[]): [number, number] {
  let w = y.map(() => 1);
  let p: [number, number] = [1, 0];
  for (let it = 0; it < 60; it++) {
    let aa = 0,
      ab = 0,
      bb = 0,
      ay = 0,
      by = 0;
    for (let i = 0; i < y.length; i++) {
      aa += w[i]! * a[i]! * a[i]!;
      ab += w[i]! * a[i]! * b[i]!;
      bb += w[i]! * b[i]! * b[i]!;
      ay += w[i]! * a[i]! * y[i]!;
      by += w[i]! * b[i]! * y[i]!;
    }
    const det = aa * bb - ab * ab;
    if (!(Math.abs(det) > 1e-18)) break;
    p = [(ay * bb - by * ab) / det, (by * aa - ay * ab) / det];
    w = y.map((v, i) => 1 / Math.max(1e-4, Math.abs(v - p[0] * a[i]! - p[1] * b[i]!)));
  }
  return p;
}

const fitsLast: Record<string, unknown> = {};

function fit(rows: Row[]) {
  for (const h of HORIZONS)
    for (const r of rows) {
      const m2 = r.f[h].M2;
      if (m2 === null) continue;
      const x = Math.log(m2);
      const prior = rows.filter((q) => q.close < r.close && q.f[h].M2 !== null);
      if (prior.length < MIN_PRIOR) {
        r.f[h].M3 = m2;
        r.f[h].M4 = m2;
        continue;
      }
      const quiet = (q: Row) => Math.abs(Math.log(q.f[h].M2!)) < 0.25 * q.sigma;
      const group = prior.filter((q) => quiet(q) === quiet(r));
      const use = group.length >= MIN_GROUP ? group : prior;
      const b = lad1(
        use.map((q) => Math.log(q.f[h].M2!)),
        use.map((q) => Math.log(q.y)),
      );
      r.f[h].M3 = Math.exp(b * x);
      const wf = prior.filter((q) => q.fut[h] !== null);
      if (r.fut[h] === null || wf.length < MIN_PRIOR) r.f[h].M4 = m2;
      else {
        const [p, c] = lad2(
          wf.map((q) => Math.log(q.f[h].M2!)),
          wf.map((q) => q.fut[h]!),
          wf.map((q) => Math.log(q.y)),
        );
        r.f[h].M4 = Math.exp(p * x + c * r.fut[h]!);
        fitsLast[`M4.${h}`] = { weekend: r.close, venueMedian: p, futures: c };
      }
      fitsLast[`M3.${h}.${quiet(r) ? "quiet" : "loud"}`] = { weekend: r.close, slope: b };
    }
}

// ---------------------------------------------------------------- scoring

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 95% intervals for the share closer and the cut in mean error, resampling whole weekends. */
function bootstrap(rs: Array<{ close: string; e: number; e0: number }>) {
  const by = new Map<string, { n: number; w: number; e: number; e0: number }>();
  for (const r of rs) {
    const b = by.get(r.close) ?? { n: 0, w: 0, e: 0, e0: 0 };
    b.n++;
    b.w += Math.abs(r.e) < Math.abs(r.e0) ? 1 : 0;
    b.e += Math.abs(r.e);
    b.e0 += Math.abs(r.e0);
    by.set(r.close, b);
  }
  const ws = [...by.values()];
  if (ws.length < 2) return null;
  const rand = rng(20261216);
  const beat: number[] = [];
  const cut: number[] = [];
  for (let d = 0; d < DRAWS; d++) {
    let n = 0,
      w = 0,
      e = 0,
      e0 = 0;
    for (let i = 0; i < ws.length; i++) {
      const b = ws[Math.floor(rand() * ws.length)]!;
      n += b.n;
      w += b.w;
      e += b.e;
      e0 += b.e0;
    }
    beat.push(w / n);
    cut.push(1 - e / e0);
  }
  const ci = (xs: number[]) => {
    const s = sortedAsc(xs);
    return [s[Math.floor(0.025 * DRAWS)]!, s[Math.floor(0.975 * DRAWS)]!];
  };
  return { closer: ci(beat), meanErrorCut: ci(cut) };
}

type Judge = "print" | "ten" | "open";
const actual = (r: Row, j: Judge) => (j === "print" ? r.y : j === "ten" ? r.y10 : r.yOpen);

function score(rows: Row[], h: Horizon, m: ModelId, all: Row[], judge: Judge = "print") {
  const rs = rows.filter((r) => r.f[h][m] !== null && actual(r, judge) !== null);
  if (!rs.length) return null;
  const e = rs.map((r) => Math.log(actual(r, judge)! / r.f[h][m]!));
  const e0 = rs.map((r) => Math.log(actual(r, judge)!));
  const abs = (xs: number[]) => xs.map(Math.abs);
  let covered = 0;
  let banded = 0;
  const crps: number[] = [];
  const crps0: number[] = [];
  if (judge === "print")
    for (const r of rs) {
      const z = all
        .filter((q) => q.close < r.close && q.f[h][m] !== null)
        .map((q) => Math.log(q.y / q.f[h][m]!) / q.sigma);
      if (z.length < MIN_PRIOR) continue;
      const s = sortedAsc(z);
      banded++;
      if (inBand(bandFromErrors(r.f[h][m]!, r.sigma, s, 0.95), r.y)) covered++;
      crps.push(
        crpsEnsemble(
          s.map((zi) => Math.log(r.f[h][m]!) + r.sigma * zi),
          Math.log(r.y),
        ),
      );
      crps0.push(Math.abs(Math.log(r.y)));
    }
  const closer = beatRate(e, e0)!;
  const coverage = banded ? covered / banded : null;
  const usd = rs.filter((r) => r.depositsUsd !== null);
  const off = (p: (r: Row) => number) =>
    usd.reduce((s, r) => s + r.depositsUsd! * Math.abs(actual(r, judge)! - p(r)), 0);
  const frozenUsd = off(() => 1);
  const oursUsd = off((r) => r.f[h][m]!);
  return {
    n: rs.length,
    weekends: new Set(rs.map((r) => r.close)).size,
    closer,
    closerCount: e.filter((x, i) => Math.abs(x) < Math.abs(e0[i]!)).length,
    medianErrorPct: { ours: medianOf(abs(e))! * 100, frozen: medianOf(abs(e0))! * 100 },
    meanErrorPct: { ours: mean(abs(e)) * 100, frozen: mean(abs(e0)) * 100 },
    meanErrorCut: 1 - mean(abs(e)) / mean(abs(e0)),
    ci95: bootstrap(rs.map((r, i) => ({ close: r.close, e: e[i]!, e0: e0[i]! }))),
    band95: { n: banded, covered, coverage },
    crpsPct: crps.length
      ? { n: crps.length, ours: mean(crps) * 100, frozen: mean(crps0) * 100 }
      : null,
    depositsMispricedUsd: {
      frozen: frozenUsd,
      ours: oursUsd,
      cut: frozenUsd > 0 ? 1 - oursUsd / frozenUsd : null,
    },
    bar: passVerdict(closer, coverage),
  };
}

function alarms(rows: Row[]) {
  const moved = rows.filter((r) => Math.abs(r.y - 1) >= 0.01);
  const rang = rows.filter((r) => r.alarm);
  const right = rang.filter((r) => Math.abs(r.y - 1) >= 0.01 && r.y > 1 === r.alarm!.up);
  return {
    n: rows.length,
    moves: moved.length,
    alarms: rang.length,
    right: right.length,
    rightShare: rang.length ? right.length / rang.length : null,
    movesWarned: moved.length ? right.length / moved.length : null,
    medianHoursBeforeOpen: medianOf(right.map((r) => r.alarm!.hoursBeforeOpen)),
  };
}

function weekendTable(rows: Row[], h: Horizon) {
  return [...new Set(rows.map((r) => r.close))].map((close) => {
    const rs = rows.filter((r) => r.close === close && r.f[h].M2 !== null);
    const e = rs.map((r) => Math.abs(Math.log(r.y / r.f[h].M2!)));
    const e0 = rs.map((r) => Math.abs(Math.log(r.y)));
    const closer = e.filter((x, i) => x < e0[i]!).length;
    return {
      close,
      open: rs[0]?.open ?? null,
      stocks: rs.length,
      withPerps: rs.filter((r) => r.perps[h] > 0).length,
      closer,
      medianErrorPct: { ours: (medianOf(e) ?? NaN) * 100, frozen: (medianOf(e0) ?? NaN) * 100 },
      meanMovePct: mean(e0) * 100,
    };
  });
}

/**
 * That loan's health at our price, hour by hour. Its collateral is all NVDAx, so health is
 * liquidation LTV / LTV at the frozen price, times our price over the frozen price.
 */
function loanWarning(path: Array<[string, number]>) {
  const file = readOut<{
    seriesColumns: string[];
    obligations: Array<{
      obligation: string;
      hourly?: Record<string, Array<Array<string | number>>>;
    }>;
    liquidations: Array<{ obligation: string; time: string; repaidUsd: number }>;
  }>("kamino-nvdax-loans.json");
  const o = file.obligations.find((x) => x.obligation.startsWith(LOAN.prefix))!;
  const col = (c: string) => file.seriesColumns.indexOf(c);
  const hit = file.liquidations
    .filter((l) => l.obligation === o.obligation)
    .sort((a, b) => a.time.localeCompare(b.time))[0]!;
  const hourly = path.flatMap(([t, f]) => {
    const r = o.hourly![LOAN.event]!.find((x) => Date.parse(String(x[0])) === Date.parse(t));
    if (!r) return [];
    const frozen = Number(r[col("liqLtv")]) / Number(r[col("ltv")]);
    return [{ t, healthFrozen: frozen, healthOurs: frozen * f }];
  });
  const below = hourly.filter((x) => x.healthOurs < 1);
  // the start of the last unbroken run under 1, up to the open
  let i = hourly.length;
  while (i > 0 && hourly[i - 1]!.healthOurs < 1) i--;
  const held = hourly[i]?.t ?? null;
  const hours = (t: string | null) => (t ? (Date.parse(hit.time) - Date.parse(t)) / HOUR : null);
  return {
    obligation: o.obligation,
    debtUsd: Number(
      o.hourly![LOAN.event]!.find(
        (x) => Date.parse(String(x[0])) === Date.parse(path.at(-1)![0]) - HOUR,
      )?.[col("borrowsUsd")] ?? NaN,
    ),
    liquidatedAt: hit.time,
    repaidUsd: hit.repaidUsd,
    lowestHealthAtFrozenPrice: Math.min(...hourly.map((x) => x.healthFrozen)),
    firstBelowOne: { at: below[0]?.t ?? null, hoursBefore: hours(below[0]?.t ?? null) },
    belowOneUntilTheOpenSince: { at: held, hoursBefore: hours(held) },
    hourly,
  };
}

/** Per stock before the open: the move each price implied, the move that printed, and each miss. */
function detail(rows: Row[], close: string) {
  return rows
    .filter((r) => r.close === close && r.f.preopen.M2 !== null)
    .map((r) => {
      const ours = Math.abs(Math.log(r.y / r.f.preopen.M2!)) * 100;
      const frozen = Math.abs(Math.log(r.y)) * 100;
      return {
        ticker: r.ticker,
        calledMovePct: (r.f.preopen.M2! - 1) * 100,
        printedMovePct: (r.y - 1) * 100,
        missPct: { ours, frozen },
        closer: ours < frozen,
      };
    });
}

function analyse(rows: Row[]) {
  const withPerp = (h: Horizon) => rows.filter((r) => r.perps[h] > 0);
  const per = <T>(f: (h: Horizon) => T) => ({ cutoff: f("cutoff"), preopen: f("preopen") });
  const said = (h: Horizon, t: number) =>
    withPerp(h).filter((r) => Math.abs(r.f[h].M2! - 1) >= t / 100);
  const moved = (h: Horizon, t: number) => withPerp(h).filter((r) => Math.abs(r.y - 1) >= t / 100);
  const tables = per((h) => weekendTable(rows, h));
  const big = tables.preopen.filter((w) => w.stocks >= 8);
  const ranked = [...big].sort(
    (a, b) => b.closer / b.stocks - a.closer / a.stocks || b.meanMovePct - a.meanMovePct,
  );
  return {
    primary: per((h) => score(withPerp(h), h, "M2", rows)),
    primaryTenOClockJudge: per((h) => score(withPerp(h), h, "M2", rows, "ten")),
    /** How often the second judge's sample still showed the frozen price on a stock that moved 1%+. */
    tenOClockCheck: (() => {
      const m = rows.filter((r) => r.y10 !== null && Math.abs(r.y - 1) >= 0.01);
      const still = m.filter((r) => Math.abs(r.y10! - 1) < 0.0025).length;
      return { movedOnePct: m.length, sampleStillFrozen: still };
    })(),
    primaryOfficialOpenJudge_addedAfterTheRun: per((h) =>
      score(withPerp(h), h, "M2", rows, "open"),
    ),
    whenItSpeaksOfficialOpen_addedAfterTheRun: per((h) => score(said(h, 1), h, "M2", rows, "open")),
    modelsOnPerpRows: per((h) =>
      Object.fromEntries(MODELS.map((m) => [m, score(withPerp(h), h, m, rows)])),
    ),
    modelsOnAllRows: per((h) =>
      Object.fromEntries(MODELS.map((m) => [m, score(rows, h, m, rows)])),
    ),
    whenItSpeaks: per((h) =>
      THRESHOLDS.map((t) => ({ thresholdPct: t, ...score(said(h, t), h, "M2", rows) })),
    ),
    weekendsThatMoved_afterTheFact: per((h) =>
      THRESHOLDS.map((t) => ({ thresholdPct: t, ...score(moved(h, t), h, "M2", rows) })),
    ),
    alarms: alarms(withPerp("preopen")),
    loanWarning: loanWarning(loanPath),
    weekends: {
      ...per((h) => ({
        majorityCloser: tables[h].filter((w) => w.closer * 2 > w.stocks).length,
        tied: tables[h].filter((w) => w.closer * 2 === w.stocks).length,
        minorityCloser: tables[h].filter((w) => w.closer * 2 < w.stocks).length,
      })),
      best_pickedAfterTheFact: ranked
        .slice(0, 3)
        .map((w) => ({ ...w, rows: detail(rows, w.close) })),
      worst: ranked
        .slice(-3)
        .reverse()
        .map((w) => ({ ...w, rows: detail(rows, w.close) })),
      table: tables.preopen,
    },
  };
}

// ---------------------------------------------------------------- main

const COLUMNS = [
  "ticker",
  "close",
  "open",
  "y",
  "sigma",
  "y10",
  "depositsUsd",
  "perpsCutoff",
  "perpsPreopen",
  "futCutoff",
  "futPreopen",
  "M1cutoff",
  "M2cutoff",
  "M1preopen",
  "M2preopen",
  "alarmHoursBeforeOpen",
  "alarmUp",
  "yOpen",
];

const pack = (r: Row) => [
  r.ticker,
  r.close,
  r.open,
  r.y,
  r.sigma,
  r.y10,
  r.depositsUsd && Math.round(r.depositsUsd),
  r.perps.cutoff,
  r.perps.preopen,
  r.fut.cutoff,
  r.fut.preopen,
  r.f.cutoff.M1,
  r.f.cutoff.M2,
  r.f.preopen.M1,
  r.f.preopen.M2,
  r.alarm?.hoursBeforeOpen ?? null,
  r.alarm?.up ?? null,
  r.yOpen,
];

const unpack = (c: unknown[]): Row => ({
  ticker: String(c[0]),
  close: String(c[1]),
  open: String(c[2]),
  y: Number(c[3]),
  sigma: Number(c[4]),
  y10: num(c[5]),
  yOpen: Number(c[17]),
  depositsUsd: num(c[6]),
  perps: { cutoff: Number(c[7]), preopen: Number(c[8]) },
  fut: { cutoff: num(c[9]), preopen: num(c[10]) },
  f: {
    cutoff: { M1: num(c[11]), M2: num(c[12]), M3: null, M4: null },
    preopen: { M1: num(c[13]), M2: num(c[14]), M3: null, M4: null },
  },
  alarm: c[15] === null ? null : { hoursBeforeOpen: Number(c[15]), up: Boolean(c[16]) },
});

/** The compact copy the Called-shot page reads. */
function writeWeb(r: ReturnType<typeof analyse>, generatedAt: string) {
  const slim = (s: ReturnType<typeof score>) =>
    s && {
      n: s.n,
      weekends: s.weekends,
      closer: s.closer,
      closerCount: s.closerCount,
      medianErrorPct: s.medianErrorPct,
      meanErrorPct: s.meanErrorPct,
      meanErrorCut: s.meanErrorCut,
      ci95: s.ci95,
      band95: s.band95,
      depositsMispricedUsd: s.depositsMispricedUsd,
    };
  const said = r.whenItSpeaks.preopen.find((x) => x.thresholdPct === 1)!;
  const { hourly: _hourly, ...loan } = r.loanWarning;
  const web = {
    generatedAt,
    script: SCRIPT,
    dataset: "research/out/perp-record.json",
    market: KAMINO_MARKETS.xstocks.name,
    said1: slim(said as NonNullable<ReturnType<typeof score>>),
    preopen: slim(r.primary.preopen),
    cutoff: slim(r.primary.cutoff),
    officialOpen: slim(r.primaryOfficialOpenJudge_addedAfterTheRun.preopen),
    weekends: {
      won: r.weekends.preopen.majorityCloser,
      tied: r.weekends.preopen.tied,
      lost: r.weekends.preopen.minorityCloser,
      table: r.weekends.table.map((w) => [w.close, w.open, w.closer, w.stocks]),
    },
    examples: r.weekends.best_pickedAfterTheFact.map((w) => ({
      close: w.close,
      open: w.open,
      closer: w.closer,
      stocks: w.stocks,
      withPerps: w.withPerps,
      medianErrorPct: w.medianErrorPct,
      rows: w.rows,
    })),
    loan,
  };
  writeFileSync(
    join(REPO_DIR, "apps/web/src/data/perp-record.json"),
    `${JSON.stringify(roundDeep(web, 6), null, 2)}\n`,
  );
  console.log("wrote apps/web/src/data/perp-record.json");
}

async function main() {
  const check = process.argv[2] === "check";
  // Score the rounded rows that are committed, so `check` reproduces the file exactly.
  const packed = check
    ? readOut<{ rows: unknown[][] }>("perp-record.json").rows
    : (roundDeep((await build()).map(pack), 6) as unknown[][]);
  if (check) loanPath = readOut<{ loanPath: typeof loanPath }>("perp-record.json").loanPath;
  else loanPath = roundDeep(loanPath, 6) as typeof loanPath;
  const rows = packed.map(unpack);
  fit(rows);
  const results = roundDeep(analyse(rows), 6);
  if (check) {
    const was = JSON.stringify(readOut<{ results: unknown }>("perp-record.json").results);
    const same = was === JSON.stringify(results);
    console.log(same ? "ok: every result recomputes from the committed rows" : "MISMATCH");
    if (!same) process.exitCode = 1;
  } else {
    const generatedAt = isoUtc(Math.floor(Date.now() / 1000) * 1000);
    writeWeb(results as ReturnType<typeof analyse>, generatedAt);
    writeOut("perp-record.json", {
      meta: {
        script: SCRIPT,
        generatedAt,
        protocol: "docs/results-protocol.md",
        bar: PASS_BAR,
        sources:
          "Perp candles: Bitget, Hyperliquid (xyz), Binance, Bybit public APIs. Nasdaq futures: Yahoo. Pool candles: CoinGecko API. Prints and deposits: Kamino reserve history.",
        disclaimer: "Measures risk; not financial advice.",
      },
      results,
      lastFits: fitsLast,
      loanPath,
      rowColumns: COLUMNS,
      rows: packed,
    });
  }
  const r = results as ReturnType<typeof analyse>;
  const line = (s: ReturnType<typeof score>) =>
    s &&
    `n=${s.n} wk=${s.weekends} closer=${(s.closer * 100).toFixed(1)}% med=${s.medianErrorPct.ours.toFixed(2)}/${s.medianErrorPct.frozen.toFixed(2)} mean=${s.meanErrorPct.ours.toFixed(2)}/${s.meanErrorPct.frozen.toFixed(2)} cut=${(s.meanErrorCut * 100).toFixed(0)}% cov=${((s.band95.coverage ?? NaN) * 100).toFixed(1)}% crps=${s.crpsPct?.ours.toFixed(2)}/${s.crpsPct?.frozen.toFixed(2)} usd=${((s.depositsMispricedUsd.cut ?? NaN) * 100).toFixed(0)}% ci=${JSON.stringify(s.ci95)}`;
  for (const h of HORIZONS) {
    console.log(
      `\n== ${h}\nprimary      ${line(r.primary[h])}\n10:00 judge  ${line(r.primaryTenOClockJudge[h])}\nopen judge   ${line(r.primaryOfficialOpenJudge_addedAfterTheRun[h])}\nopen, >=1%   ${line(r.whenItSpeaksOfficialOpen_addedAfterTheRun[h])}`,
    );
    for (const m of MODELS) console.log(`${m} perp rows ${line(r.modelsOnPerpRows[h][m]!)}`);
    for (const m of MODELS) console.log(`${m} all rows  ${line(r.modelsOnAllRows[h][m]!)}`);
    for (const t of r.whenItSpeaks[h])
      console.log(`says >=${t.thresholdPct}%   ${line(t as never)}`);
    for (const t of r.weekendsThatMoved_afterTheFact[h])
      console.log(`moved >=${t.thresholdPct}%  ${line(t as never)}`);
  }
  console.log("\nalarms", r.alarms);
  console.log("weekends", r.weekends.cutoff, r.weekends.preopen);
  console.log("best", r.weekends.best_pickedAfterTheFact, "worst", r.weekends.worst);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
