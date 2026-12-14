// Track record: the shadow price scored as a forecast of the lending oracle's first print after
// every weekend freeze, judged by the print itself (on chain), against the Friday close the oracle
// holds and, where it exists, a perp-only price. Then the weekend-safe LTV that follows from the
// forecast band, and the liquidations and bad debt it would have avoided on recorded loans.
//
// History: every weekend since the xStocks reserves opened on Kamino (July 2025), each stock in
// Kamino's xStocks market (and the three in Sentora's). Judge: Kamino's hourly reserve history
// (assetPriceUSD, the price the reserve used), first value after the freeze that differs from the
// frozen one. Forecast: the token-market shadow proxy (CoinGecko pool candles, as calibration.ts).
// Tonight (held out): the called shot's locked forecast (recorder, perps included) against the
// recorder's first prints, scored with bands built only from the history above.
//
// Run: node --env-file=.env research/scripts/track-record.ts        (key only on a cache miss)
// Output: research/out/track-record.json, apps/web/src/data/track-record.json (compact),
//         research/charts/track-record.svg
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  bandFromErrors,
  beatRate,
  collateralFactor,
  crpsEnsemble,
  inBand,
  medianOf,
  passVerdict,
  PASS_BAR,
  quantileOf,
  sortedAsc,
  weekendSafeLtv,
  type Band,
} from "../../packages/engine/src/track.ts";
import { ASSETS, type Asset } from "../lib/assets.ts";
import { loadBars } from "../lib/bars.ts";
import {
  CACHE_DIR,
  ensureDir,
  fetchJsonCached,
  OUT_DIR,
  readOut,
  REPO_DIR,
  roundDeep,
  scriptPath,
  writeChart,
  writeOut,
} from "../lib/common.ts";
import { KAMINO_MARKETS, reserveHistory, type ReservePoint } from "../lib/kamino.ts";
import { loadPools, loadPoolSeries, shadowAt, type PoolSeries } from "../lib/pools.ts";
import { std } from "../lib/stats.ts";
import { chart, COLORS, type Panel } from "../lib/svg.ts";
import { addDays, HOUR, isoUtc, nyToUtc } from "../lib/time.ts";
import { closures } from "./gaps.ts";

const SCRIPT = scriptPath(import.meta.url);
const RECORDER = process.env.RECORDER_URL ?? "https://recorder-production-0e34e716.up.railway.app";
/** xStocks launched on Solana on 2025-06-30; the same window as calibration.ts (pool cache reuse). */
const HISTORY_FROM = "2025-06-30";
/** Before this many earlier stock-weekends the band is not built (warm-up rows score error only). */
const MIN_PRIOR_OBS = 100;
const MIN_PRIOR_GAPS = 8;
/** Kamino reserves per stock: xStocks market (all ten) and Sentora xStocks (three). */
const RESERVES: Record<string, { xstocks: string; sentora?: string }> = {
  NVDA: {
    xstocks: "7B66Az3tJhAo4bLkX8PzTixQ9ZGyHkkjxfVLhF26sP5q",
    sentora: "4WqQtjQbewk7ptnXsX3E3Tf3M4pa9YiBsgAqjsJDkspH",
  },
  TSLA: { xstocks: "5iTiczqgUegqA3PpoNpotizMbY9n1sRWr3oL6igKvWuf" },
  SPY: {
    xstocks: "UvXjBuC7YZYaGB9Rn1PpBD1GySmjzunXgE8Zev9ua8d",
    sentora: "7Yh74hEtP75acqhQ5f2FqoHQny5TYiYBPVxkwN35rCSi",
  },
  QQQ: {
    xstocks: "2jerdAXR8r2B6z3P7P6VgSiePQX7wqcpbEqdDbm8mgeB",
    sentora: "w6diwHyXhRzmhRWwnz3jQPqTt35qFbBDcQP7T2VdgSm",
  },
  GOOGL: { xstocks: "4wg6rEkGgHaEuxMduP46C1xFZ24Lnp5YgdNkZAHxFzsN" },
  AAPL: { xstocks: "CKJbqakbPGyhziowm19LPYz636UszuezfkitmpRtcLSH" },
  MSTR: { xstocks: "Cwy2WJoswCMyfPtWTrmiaDLXC3phz3qwr1TaT4kaSAyD" },
  HOOD: { xstocks: "4UBJu5Xp1aziV9frBQBhc1RnKrgXHAWHYejQytkYr8gq" },
  CRCL: { xstocks: "57qagnQFuWw1seEqi6Z5JBvkm5xH5svdmq9dtqxG1rYy" },
  META: { xstocks: "AJPrye7NZGex2rUZhRwiAPJYxai1Ptb7DNWR3yYjtk3G" },
};
const EVENTS: Record<string, string> = {
  "2026-11-06": "Nov 7-8: the drop",
  "2026-11-13": "Nov 14-15: rally then reversal",
  "2026-11-20": "Nov 23: the pre-open jump",
};

type Horizon = "cutoff" | "preopen";
type MarketKey = "xstocks" | "sentora";

/** One stock-weekend in one Kamino market. Prices are ratios to the frozen oracle price. */
interface Row {
  ticker: string;
  market: MarketKey;
  close: string; // last session date before the closure; names the weekend
  open: string;
  event: string | null;
  frozenRaw: number; // the price the reserve held (USD per token)
  printRaw: number; // first different price after the freeze
  printAt: string; // Kamino hourly bucket label (UTC); the value is the bucket's last snapshot
  printHoursAfterT2: number;
  /** print / frozen: the move the oracle printed. */
  y: number;
  /** official open / Friday close (dividend-adjusted), for reference */
  openGap: number;
  liqLtv: number;
  maxLtv: number;
  sigma: number; // weekend gap std from this stock's closures before this weekend
  /** shadow forecast as a ratio to the frozen price, per horizon (null when no pool traded) */
  f: Record<Horizon, number | null>;
  /** age in hours of the pool candle used (0 = the candle ending at the horizon) */
  age: Record<Horizon, number | null>;
  /** scored fields, filled once the expanding window is known */
  band: Record<Horizon, Band | null>;
  crps: Record<Horizon, number | null>;
  crpsClimatology: number | null;
}

// ------------------------------------------------------------------ history: Kamino judge

function closeHour(date: string): number {
  const md = date.slice(5);
  if (md === "12-24" || md === "07-03") return 13;
  const [y] = date.split("-").map(Number) as [number];
  const nov1 = new Date(Date.UTC(y, 10, 1)).getUTCDay();
  const thanksgiving = 1 + ((4 - nov1 + 7) % 7) + 21;
  if (date === `${y}-11-${String(thanksgiving + 1).padStart(2, "0")}`) return 13;
  return 16;
}

async function reserveSeries(
  market: string,
  reserve: string,
  fromIso: string,
  toIso: string,
): Promise<ReservePoint[]> {
  const out = new Map<string, ReservePoint>();
  let start = new Date(`${fromIso.slice(0, 7)}-01T00:00:00.000Z`);
  const end = new Date(toIso);
  while (start < end) {
    const next = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
    const pts = await reserveHistory(market, reserve, start.toISOString(), next.toISOString());
    for (const p of pts) out.set(p.t, p);
    start = next;
  }
  return [...out.values()].sort((a, b) => a.t.localeCompare(b.t));
}

interface Freeze {
  frozenRaw: number;
  printRaw: number;
  printAt: string;
  printMs: number;
  liqLtv: number;
  maxLtv: number;
}

type FreezeResult = { ok: true; v: Freeze } | { ok: false; reason: string };

/** Hourly reserve values wobble by up to ~0.1% while the feed is closed (Kamino's own refreshes). */
const FROZEN_TOL = 0.0025;
/** The 08:00 ET sample drifts by up to ~0.2% before the open; a move past this is the reopen. */
const PRINT_TOL = 0.003;

/**
 * The reserve's freeze over one closure and its first print after the open.
 * Frozen: the Saturday-noon value, with every hourly value from Saturday 00:00 ET to the cut-off
 * within 0.25% of it. Print: the first hourly sample that ends after the 09:30 ET open (Kamino's
 * bucket label is the hour's start, its value the last snapshot inside the hour): the 09:00 ET
 * sample if it has left the frozen price by more than 0.3%, else the 10:00 ET sample (or the next
 * one present, up to 12:00 ET). Weekends that fail either test are reported, not scored.
 */
function freezeOf(points: Map<number, ReservePoint>, close: string, open: string): FreezeResult {
  const sat = addDays(close, 1);
  const cutoff = nyToUtc(addDays(open, -1), 19, 15);
  const at = (ms: number) => points.get(Math.floor(ms / HOUR) * HOUR);
  const mid = at(nyToUtc(sat, 12));
  if (!mid || !(mid.price > 0)) return { ok: false, reason: "no reserve price on Saturday" };
  for (let t = nyToUtc(sat, 0); t <= cutoff - HOUR; t += HOUR) {
    const p = at(t);
    if (p && p.price > 0 && Math.abs(p.price / mid.price - 1) > FROZEN_TOL)
      return { ok: false, reason: "oracle not frozen (moved more than 0.25% before the cut-off)" };
  }
  const p9 = at(nyToUtc(open, 9));
  let print: { p: ReservePoint; t: number } | null =
    p9 && p9.price > 0 && Math.abs(p9.price / mid.price - 1) > PRINT_TOL
      ? { p: p9, t: nyToUtc(open, 9) }
      : null;
  for (let h = 10; !print && h <= 12; h++) {
    const p = at(nyToUtc(open, h));
    if (p && p.price > 0) print = { p, t: nyToUtc(open, h) };
  }
  if (!print)
    return {
      ok: false,
      reason: "no reserve sample between 09:00 and 12:00 ET on the reopening day",
    };
  return {
    ok: true,
    v: {
      frozenRaw: mid.price,
      printRaw: print.p.price,
      printAt: print.p.t,
      printMs: print.t,
      liqLtv: mid.liquidationThreshold,
      maxLtv: mid.loanToValue,
    },
  };
}

/** Pool-composite price at the candle ending at `endMs`, or up to 3 hours earlier. */
function tokenAt(series: PoolSeries[], endMs: number): { price: number; age: number } | null {
  for (let k = 0; k <= 3; k++) {
    const s = shadowAt(series, (endMs - HOUR) / 1000 - k * 3600);
    if (s) return { price: s.price, age: k };
  }
  return null;
}

/** Token price at the Friday close: the candle ending at the close, or the median of the last three. */
function anchorAt(series: PoolSeries[], tClose: number): number | null {
  const last = shadowAt(series, tClose / 1000 - 3600);
  const recent = [1, 2, 3]
    .map((k) => shadowAt(series, tClose / 1000 - k * 3600)?.price)
    .filter((x): x is number => x != null);
  if (!recent.length) return null;
  const m = sortedAsc(recent)[Math.floor(recent.length / 2)]!;
  return last && Math.abs(Math.log(last.price / m)) <= 0.03 ? last.price : m;
}

interface GapRow {
  close: string;
  kind: string;
  logGap: number;
}

const skipped: Array<{ ticker: string; market: MarketKey; close: string; reason: string }> = [];

async function historyFor(a: Asset, gapRows: GapRow[], rows: Row[]) {
  const res = RESERVES[a.ticker];
  if (!res) return;
  const bars = await loadBars(a.ticker);
  const barByDate = new Map(bars.map((b) => [b.date, b]));
  const ws = closures(bars).filter((g) => g.kind !== "midweek-holiday" && g.close >= HISTORY_FROM);
  if (!ws.length) return;
  const pools = await loadPools(a);
  const series = pools.length
    ? await loadPoolSeries(
        a,
        pools,
        "hour",
        nyToUtc(ws[0]!.close, 12),
        nyToUtc(ws[ws.length - 1]!.open, 12),
      )
    : [];
  const markets: Array<[MarketKey, string, string]> = [
    ["xstocks", KAMINO_MARKETS.xstocks.market, res.xstocks],
  ];
  if (res.sentora) markets.push(["sentora", KAMINO_MARKETS.sentora.market, res.sentora]);
  for (const [mk, market, reserve] of markets) {
    const pts = await reserveSeries(
      market,
      reserve,
      `${HISTORY_FROM}T00:00:00.000Z`,
      isoUtc(nyToUtc(ws[ws.length - 1]!.open, 18)),
    );
    const byHour = new Map(pts.map((p) => [Math.floor(Date.parse(p.t) / HOUR) * HOUR, p]));
    for (const w of ws) {
      const fz = freezeOf(byHour, w.close, w.open);
      if (!fz.ok) {
        // Before the reserve listed there is simply no price; only report weekends after it.
        if (
          pts.length &&
          Date.parse(pts[0]!.t) < nyToUtc(w.close, 12) &&
          pts.some((p) => p.price > 0 && Date.parse(p.t) < nyToUtc(w.close, 12))
        )
          skipped.push({ ticker: a.ticker, market: mk, close: w.close, reason: fz.reason });
        continue;
      }
      const prior = gapRows.filter((g) => g.close < w.close && g.kind !== "H").map((g) => g.logGap);
      if (prior.length < MIN_PRIOR_GAPS) {
        skipped.push({
          ticker: a.ticker,
          market: mk,
          close: w.close,
          reason: `fewer than ${MIN_PRIOR_GAPS} earlier weekend gaps for sigma`,
        });
        continue;
      }
      const closeBar = barByDate.get(w.close);
      const openBar = barByDate.get(w.open);
      if (!closeBar || !openBar) continue;
      const anchor = series.length ? anchorAt(series, nyToUtc(w.close, closeHour(w.close))) : null;
      const cut = series.length ? tokenAt(series, nyToUtc(addDays(w.open, -1), 19)) : null;
      const pre = series.length ? tokenAt(series, nyToUtc(w.open, 9)) : null;
      const T2 = nyToUtc(w.open, 9, 30);
      const y = fz.v.printRaw / fz.v.frozenRaw;
      if (
        Math.abs(Math.log(y)) > 0.5 ||
        (anchor && Math.abs(Math.log(fz.v.frozenRaw / anchor)) > 0.15)
      ) {
        skipped.push({
          ticker: a.ticker,
          market: mk,
          close: w.close,
          reason: "reserve not live yet (placeholder price far from the token market)",
        });
        continue;
      }
      rows.push({
        ticker: a.ticker,
        market: mk,
        close: w.close,
        open: w.open,
        event: EVENTS[w.close] ?? null,
        frozenRaw: fz.v.frozenRaw,
        printRaw: fz.v.printRaw,
        printAt: fz.v.printAt,
        printHoursAfterT2: (fz.v.printMs - T2) / HOUR,
        y,
        openGap: openBar.open / (closeBar.close - openBar.div),
        liqLtv: fz.v.liqLtv,
        maxLtv: fz.v.maxLtv,
        sigma: std(prior),
        f: {
          cutoff: anchor && cut ? cut.price / anchor : null,
          preopen: anchor && pre ? pre.price / anchor : null,
        },
        age: { cutoff: cut?.age ?? null, preopen: pre?.age ?? null },
        band: { cutoff: null, preopen: null },
        crps: { cutoff: null, preopen: null },
        crpsClimatology: null,
      });
    }
  }
}

/**
 * Expanding window: each row's band and CRPS come only from standardized errors of weekends that
 * closed before it (all stocks pooled, the row's own market). The climatology baseline is the
 * Friday close with the stock's own earlier weekend gaps as its distribution.
 */
function score(rows: Row[], gapsByTicker: Map<string, GapRow[]>) {
  for (const h of ["cutoff", "preopen"] as Horizon[]) {
    for (const r of rows) {
      const f = r.f[h];
      if (f === null) continue;
      // Sentora rows borrow the xStocks history (the headline market has the longer record).
      const prior = rows
        .filter((x) => x.market === "xstocks" && x.close < r.close && x.f[h] !== null)
        .map((x) => Math.log(x.y / x.f[h]!) / x.sigma);
      if (prior.length < MIN_PRIOR_OBS) continue;
      const z = sortedAsc(prior);
      r.band[h] = bandFromErrors(f, r.sigma, z, 0.95);
      r.crps[h] = crpsEnsemble(
        z.map((zi) => Math.log(f) + r.sigma * zi),
        Math.log(r.y),
      );
    }
  }
  for (const r of rows) {
    const g = (gapsByTicker.get(r.ticker) ?? [])
      .filter((x) => x.close < r.close && x.kind !== "H")
      .map((x) => x.logGap);
    if (g.length >= MIN_PRIOR_GAPS) r.crpsClimatology = crpsEnsemble(g, Math.log(r.y));
  }
}

// ------------------------------------------------------------------ summaries

const pct = (x: number | null) => (x === null ? null : x * 100);

function summarize(rows: Row[], h: Horizon) {
  const sc = rows.filter((r) => r.f[h] !== null);
  const eS = sc.map((r) => Math.log(r.y / r.f[h]!));
  const eF = sc.map((r) => Math.log(r.y));
  const banded = sc.filter((r) => r.band[h] !== null);
  const covered = banded.filter((r) => inBand(r.band[h]!, r.y)).length;
  const below = banded.filter((r) => r.y < r.band[h]!.lo).length;
  const crpsRows = banded.filter((r) => r.crps[h] !== null && r.crpsClimatology !== null);
  const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
  const beat = beatRate(eS, eF);
  const coverage = banded.length ? covered / banded.length : null;
  return {
    n: sc.length,
    weekends: new Set(sc.map((r) => r.close)).size,
    medianAbsErrorPct: {
      shadow: pct(medianOf(eS.map(Math.abs))),
      fridayClose: pct(medianOf(eF.map(Math.abs))),
      perpOnly: null,
    },
    meanAbsErrorPct: {
      shadow: pct(mean(eS.map(Math.abs))),
      fridayClose: pct(mean(eF.map(Math.abs))),
      perpOnly: null,
    },
    beatsFridayClose: beat,
    beatsPerpOnly: null,
    band95: {
      n: banded.length,
      covered,
      coverage,
      belowBand: below,
      aboveBand: banded.length - covered - below,
    },
    /** Mean CRPS in % log points: shadow with its band distribution, Friday close as a point (= mean abs error), Friday close with its gap history. */
    crpsPct: {
      n: crpsRows.length,
      shadow: pct(mean(crpsRows.map((r) => r.crps[h]!))),
      fridayClosePoint: pct(mean(crpsRows.map((r) => Math.abs(Math.log(r.y))))),
      fridayCloseWithGapHistory: pct(mean(crpsRows.map((r) => r.crpsClimatology!))),
    },
    verdict: passVerdict(beat, coverage),
    /** Same rows judged by the official regular-session open instead of the oracle print. */
    judgeOfficialOpen: {
      medianAbsErrorPct: {
        shadow: pct(medianOf(sc.map((r) => Math.abs(Math.log(r.openGap / r.f[h]!))))),
        fridayClose: pct(medianOf(sc.map((r) => Math.abs(Math.log(r.openGap))))),
      },
      beatsFridayClose: beatRate(
        sc.map((r) => Math.log(r.openGap / r.f[h]!)),
        sc.map((r) => Math.log(r.openGap)),
      ),
    },
  };
}

function byStock(rows: Row[], h: Horizon) {
  const out: Record<string, unknown> = {};
  for (const t of [...new Set(rows.map((r) => r.ticker))]) {
    const rs = rows.filter((r) => r.ticker === t);
    const s = summarize(rs, h);
    const banded = rs.filter((r) => r.band[h] !== null);
    const safe = banded.map((r) => weekendSafeLtv(r.liqLtv, r.band[h]!.lo));
    const last = rs[rs.length - 1]!;
    out[t] = {
      n: s.n,
      medianAbsErrorPct: s.medianAbsErrorPct,
      beatsFridayClose: s.beatsFridayClose,
      band95: s.band95,
      crpsPct: s.crpsPct,
      worstPrint: rs.reduce(
        (w, r) => (Math.abs(Math.log(r.y)) > Math.abs(Math.log(w.y)) ? r : w),
        rs[0]!,
      ).close,
      ltv: {
        maxLtv: last.maxLtv,
        liqLtv: last.liqLtv,
        safeLtvMedian: medianOf(safe),
        safeLtvMin: safe.length ? Math.min(...safe) : null,
        /** weekends where a loan at the safe LTV would have crossed liquidation (print under the band low) */
        safeLtvBreached: banded.filter((r) => r.y < r.band[h]!.lo).length,
        weekends: banded.length,
      },
    };
  }
  return out;
}

// ------------------------------------------------------------------ recorded loans (Nov, NVDAx)

interface LoanFile {
  seriesColumns: string[];
  obligations: Array<{
    obligation: string;
    market: string;
    marketName: string;
    hourly?: Record<string, Array<Array<number | string>>>;
  }>;
  liquidations: Array<{
    obligation: string;
    market: string;
    time: string;
    repaidUsd: number;
    seizedUsd: number;
    nvdaxSeized: number;
  }>;
  windows: Array<{ event: string; freezeStart: string; freezeEnd: string }>;
}

const EVENT_CLOSE: Record<string, string> = {
  E1: "2026-11-06",
  E2: "2026-11-13",
  E3: "2026-11-20",
};

/**
 * Each NVDAx-backed Kamino loan just before the print (the last hourly row before it), restated at
 * the print with only the NVDAx leg moving: liquidatable when its LTV passes its liquidation LTV,
 * bad debt when LTV passes 1. "Avoided": had the loan been held to the weekend-safe LTV (from the
 * band at the cut-off), would it still have been liquidatable or short at the print?
 */
function loanOutcomes(rows: Row[]) {
  const file = readOut<LoanFile>("kamino-nvdax-loans.json");
  const col = Object.fromEntries(file.seriesColumns.map((c, i) => [c, i])) as Record<
    string,
    number
  >;
  const out = [];
  for (const [ev, close] of Object.entries(EVENT_CLOSE)) {
    for (const mk of ["xstocks", "sentora"] as MarketKey[]) {
      const market = KAMINO_MARKETS[mk].market;
      const row = rows.find((r) => r.ticker === "NVDA" && r.market === mk && r.close === close);
      if (!row || !row.band.cutoff) continue;
      const lo = row.band.cutoff.lo;
      const printMs = Date.parse(row.printAt);
      let loans = 0;
      let debt = 0;
      const over = { loans: 0, debtUsd: 0 };
      const liq = { loans: 0, debtUsd: 0, avoidedLoans: 0, avoidedDebtUsd: 0 };
      const bad = { usd: 0, avoidedUsd: 0 };
      const accounts: string[] = [];
      const avoidedAccounts: string[] = [];
      for (const o of file.obligations) {
        if (o.market !== market) continue;
        const hs = o.hourly?.[ev];
        if (!hs?.length) continue;
        const before = hs.filter((x) => Date.parse(String(x[col.t!])) < printMs);
        const r0 = before[before.length - 1];
        if (!r0) continue;
        const ltv = Number(r0[col.ltv!]);
        const liqLtv = Number(r0[col.liqLtv!]);
        const deposits = Number(r0[col.depositsUsd!]);
        const borrows = Number(r0[col.borrowsUsd!]);
        if (!(borrows > 0) || !(deposits > 0) || !(liqLtv > 0)) continue;
        const share = (Number(r0[col.nvdaxAmount!]) * Number(r0[col.nvdaxPriceUsed!])) / deposits;
        loans++;
        debt += borrows;
        const safe = weekendSafeLtv(liqLtv, lo, share);
        const factor = collateralFactor(share, row.y);
        const ltvPrint = ltv / factor;
        const capped = Math.min(ltv, safe) / factor;
        if (ltv > safe) {
          over.loans++;
          over.debtUsd += borrows;
        }
        if (ltvPrint > liqLtv) {
          liq.loans++;
          liq.debtUsd += borrows;
          accounts.push(o.obligation);
          if (!(capped > liqLtv)) {
            avoidedAccounts.push(o.obligation);
            liq.avoidedLoans++;
            liq.avoidedDebtUsd += borrows;
          }
        }
        const short = (l: number, d: number) => (l > 1 ? d * (1 - 1 / l) : 0);
        bad.usd += short(ltvPrint, borrows);
        bad.avoidedUsd +=
          short(ltvPrint, borrows) - short(capped, borrows * (Math.min(ltv, safe) / ltv));
      }
      // On-chain liquidations of these loans within two hours of the print
      const onchain = file.liquidations.filter(
        (l) =>
          l.market === market &&
          Math.abs(Date.parse(l.time) - printMs) <= 3 * HOUR &&
          Date.parse(l.time) >= printMs - HOUR,
      );
      out.push({
        event: ev,
        weekend: close,
        label: EVENTS[close],
        market: KAMINO_MARKETS[mk].name,
        printRatio: row.y,
        bandLowRatio: lo,
        safeLtvAtFullNvdax: weekendSafeLtv(row.liqLtv, lo),
        loans,
        debtUsd: debt,
        overSafeLtv: over,
        liquidatableAtPrint: liq,
        liquidatableAccounts: accounts,
        badDebtAtPrintUsd: bad.usd,
        badDebtAvoidedUsd: bad.avoidedUsd,
        onchainLiquidationsNearPrint: {
          count: onchain.length,
          repaidUsd: onchain.reduce((s, l) => s + l.repaidUsd, 0),
          penaltyUsd: onchain.reduce((s, l) => s + (l.seizedUsd - l.repaidUsd), 0),
          ofLoansOverSafeLtv: onchain.filter((l) => accounts.includes(l.obligation)).length,
          /** repaid and penalty (seized - repaid) on the loans the weekend-safe LTV would have kept safe */
          avoidedRepaidUsd: onchain
            .filter((l) => avoidedAccounts.includes(l.obligation))
            .reduce((s, l) => s + l.repaidUsd, 0),
          avoidedPenaltyUsd: onchain
            .filter((l) => avoidedAccounts.includes(l.obligation))
            .reduce((s, l) => s + (l.seizedUsd - l.repaidUsd), 0),
        },
      });
    }
  }
  return out;
}

// ------------------------------------------------------------------ tonight (held out)

interface ForecastStock {
  asset: string;
  forecast: { price: string; bandLow: string; bandHigh: string; grade: string };
  oracles: Array<{
    protocol: "kamino" | "jupiter";
    market: string;
    marketName: string;
    frozen: string;
  }>;
  noCall: string | null;
}
interface ForecastFileLike {
  cutoff: string;
  window: { t1: string; t2: string };
  stocks: ForecastStock[];
  loans?: Array<{ account: string; protocol: string; marketName: string; debtUsd: string }>;
}
type ReconRowLike = {
  asset: string;
  protocol: string;
  market: string;
  marketName: string;
  frozen: string;
  forecast: string;
  print: string | null;
  printAt: string | null;
  noCall: string | null;
  bandLow: string;
  bandHigh: string;
};
/** /api/forecast/reconcile and research/out/called-shot-<date>.json keep the rows under summary. */
interface ReconLike {
  summary?: { rows?: ReconRowLike[] };
  rows?: ReconRowLike[];
}

async function getJson<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${RECORDER}${path}`, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** Perp-only price at a minute: weighted median of the recorder's live perp quotes (open interest capped at $20M), as the engine weighs them. */
async function perpOnly(asset: string, minute: string): Promise<number | null> {
  const cacheFile = join(CACHE_DIR, "track", `quotes-${asset}-${minute.replace(/[:.]/g, "")}.json`);
  let q: {
    rows: Array<{
      source: string;
      price_usd: string;
      weight_usd: string | null;
      stale: boolean;
      anomaly: boolean;
      observed_at: string | null;
    }>;
  } | null = null;
  if (existsSync(cacheFile)) q = JSON.parse(readFileSync(cacheFile, "utf8"));
  if (!q?.rows?.length) {
    q = await getJson(`/api/quotes?asset=${asset}&minute=${encodeURIComponent(minute)}`);
    if (q?.rows?.length) {
      ensureDir(join(CACHE_DIR, "track"));
      writeFileSync(cacheFile, JSON.stringify(q));
    }
  }
  const now = Date.parse(minute);
  const used = (q?.rows ?? [])
    .filter(
      (r) =>
        r.source === "perp" &&
        !r.stale &&
        !r.anomaly &&
        r.observed_at &&
        now - Date.parse(r.observed_at) <= 10 * 60_000 + 60_000,
    )
    .map((r) => ({ p: Number(r.price_usd), w: Math.min(Number(r.weight_usd ?? 0), 20_000_000) }))
    .filter((r) => r.p > 0 && r.w > 0)
    .sort((a, b) => a.p - b.p);
  if (!used.length) return null;
  const total = used.reduce((s, r) => s + r.w, 0);
  let cum = 0;
  for (let i = 0; i < used.length; i++) {
    cum += used[i]!.w;
    if (cum > total / 2) return used[i]!.p;
    if (cum === total / 2) return used[i + 1] ? (used[i]!.p + used[i + 1]!.p) / 2 : used[i]!.p;
  }
  return used[used.length - 1]!.p;
}

/** Latest loan snapshot saved at or before the cut-off by `track-record.ts snapshot-loans`. */
function loansAtCutoff(cutoffIso: string) {
  const dir = join(CACHE_DIR, "track", "loans");
  if (!existsSync(dir)) return null;
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort();
  const cut = Date.parse(cutoffIso);
  let best: string | null = null;
  for (const f of files) {
    const m = /^(\d{4}-\d{2}-\d{2})T(\d{2})(\d{2})(\d{2})Z\.json$/.exec(f);
    if (m && Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`) <= cut) best = f;
  }
  return best
    ? { file: best, data: JSON.parse(readFileSync(join(dir, best), "utf8")) as LoanSnapshot }
    : null;
}

interface LoanSnapshot {
  savedAt: string;
  protocols: Record<
    string,
    { snapshots: Array<{ protocol: string; minute: string }>; rows: RecorderLoan[] }
  >;
}
interface RecorderLoan {
  protocol: string;
  market: string;
  account: string;
  collateral: Array<{ asset?: string | null; market_value_usd: string }>;
  debt: Array<{ asset?: string | null; market_value_usd: string; bf_adjusted_usd?: string }>;
  deposited_value_usd: string;
  bf_adjusted_debt_usd: string;
  liquidation_borrow_usd: string;
  extra?: { market_name?: string };
}

async function snapshotLoans() {
  const dir = join(CACHE_DIR, "track", "loans");
  ensureDir(dir);
  const protocols: LoanSnapshot["protocols"] = {};
  for (const p of ["kamino", "jupiter"]) {
    const d = await getJson<{
      snapshots: Array<{ protocol: string; minute: string }>;
      rows: RecorderLoan[];
    }>(`/api/loans?protocol=${p}`);
    if (d) protocols[p] = d;
  }
  const savedAt = new Date().toISOString();
  const name = `${savedAt.slice(0, 19).replace(/:/g, "")}Z.json`;
  writeFileSync(join(dir, name), JSON.stringify({ savedAt, protocols }));
  console.log(
    `saved ${Object.values(protocols).reduce((s, x) => s + x.rows.length, 0)} loans to research/.cache/track/loans/${name}`,
  );
}

async function tonight(history: Row[]) {
  // Prefer the committed, hash-verified files (research/scripts/forecast.ts verify / reconcile).
  const files = existsSync(OUT_DIR) ? readdirSync(OUT_DIR) : [];
  const fcName = files
    .filter((f) => /^forecast-\d{4}-\d{2}-\d{2}\.json$/.test(f))
    .sort()
    .pop();
  let fc: ForecastFileLike | null = fcName
    ? JSON.parse(readFileSync(join(OUT_DIR, fcName), "utf8"))
    : ((await getJson<{ file: ForecastFileLike }>("/api/forecast"))?.file ?? null);
  // Rehearsal only (never committed): TRACK_PREVIEW=1 scores the file as it would be built now.
  const rehearsal = !fc && process.env.TRACK_PREVIEW === "1";
  if (rehearsal)
    fc = (await getJson<{ file: ForecastFileLike }>("/api/forecast/preview"))?.file ?? null;
  if (!fc) return { status: "no forecast locked yet" as const };
  const date = fc.window.t1.slice(0, 10);
  const reconName = `called-shot-${date}.json`;
  const recon: ReconLike | null = files.includes(reconName)
    ? JSON.parse(readFileSync(join(OUT_DIR, reconName), "utf8"))
    : await getJson<ReconLike>(`/api/forecast/reconcile?cutoff=${encodeURIComponent(fc.cutoff)}`);
  const zOf = (h: Horizon, mk: MarketKey) =>
    sortedAsc(
      history
        .filter((r) => r.market === mk && r.f[h] !== null)
        .map((r) => Math.log(r.y / r.f[h]!) / r.sigma),
    );
  // Horizon-matched error history: Jupiter Lend prints 45 minutes after the cut-off (pre-open
  // errors, last pool hour before the print); Kamino prints at T2, about 14 hours later (cut-off errors).
  const zCut = zOf("cutoff", "xstocks");
  const zPre = zOf("preopen", "xstocks");
  const gaps = readOut<{
    stocks: Record<string, { gaps: Array<[string, string, string, number]> }>;
  }>("gaps.json");
  const sigmaOf = (t: string) => {
    // only closures that reopened before tonight: tonight's own gap never sizes its band
    const g = (gaps.stocks[t]?.gaps ?? [])
      .filter((x) => x[1] < fc.window.t1.slice(0, 10) && x[2] !== "H")
      .map((x) => x[3]);
    return g.length >= MIN_PRIOR_GAPS ? std(g) : null;
  };
  const rows = [];
  for (const s of fc.stocks) {
    const sigma = sigmaOf(s.asset);
    const perp = await perpOnly(
      s.asset,
      (s.forecast as { minute?: string | null }).minute ?? fc.cutoff,
    );
    for (const o of s.oracles) {
      const r = (recon?.summary?.rows ?? recon?.rows)?.find(
        (x) => x.asset === s.asset && x.protocol === o.protocol && x.market === o.market,
      );
      const frozen = Number(o.frozen);
      const f = Number(s.forecast.price) / frozen;
      const print = r?.print ? Number(r.print) / frozen : null;
      const z = o.protocol === "jupiter" ? zPre : zCut;
      const band = sigma && z.length >= MIN_PRIOR_OBS ? bandFromErrors(f, sigma, z, 0.95) : null;
      rows.push({
        asset: s.asset,
        protocol: o.protocol,
        marketId: o.market,
        market: o.marketName,
        grade: s.forecast.grade,
        noCall: s.noCall,
        frozen,
        forecast: Number(s.forecast.price),
        perpOnly: perp,
        print: r?.print ? Number(r.print) : null,
        printAt: r?.printAt ?? null,
        errorPct: {
          shadow: print ? Math.log(print / f) * 100 : null,
          fridayClose: print ? Math.log(print) * 100 : null,
          perpOnly: print && perp ? Math.log(print / (perp / frozen)) * 100 : null,
        },
        band95: band ? { lo: band.lo * frozen, hi: band.hi * frozen } : null,
        inBand95: band && print ? inBand(band, print) : null,
        sourceBand: { lo: Number(s.forecast.bandLow), hi: Number(s.forecast.bandHigh) },
        inSourceBand: r?.print
          ? Number(r.print) >= Number(s.forecast.bandLow) &&
            Number(r.print) <= Number(s.forecast.bandHigh)
          : null,
        crpsPct:
          band && print && sigma
            ? crpsEnsemble(
                z.map((zi) => Math.log(f) + sigma * zi),
                Math.log(print),
              ) * 100
            : null,
        safeLtvFull: band ? { bandLowRatio: band.lo } : null,
      });
    }
  }
  const scored = rows.filter((r) => r.print !== null && r.noCall === null);
  const withPerp = scored.filter((r) => r.errorPct.perpOnly !== null);
  const banded = scored.filter((r) => r.inBand95 !== null);
  const beat = beatRate(
    scored.map((r) => r.errorPct.shadow!),
    scored.map((r) => r.errorPct.fridayClose!),
  );
  const coverage = banded.length ? banded.filter((r) => r.inBand95).length / banded.length : null;
  const loanCheck = tonightLoans(fc.cutoff, rows);
  return {
    status:
      scored.length === 0
        ? ("waiting for the first prints" as const)
        : scored.length < rows.filter((r) => r.noCall === null).length
          ? ("partial: some markets have not printed" as const)
          : ("complete" as const),
    cutoff: fc.cutoff,
    rehearsal,
    source: fcName ? `research/out/${fcName}` : `${RECORDER}/api/forecast`,
    reconcile: files.includes(reconName)
      ? `research/out/${reconName}`
      : `${RECORDER}/api/forecast/reconcile`,
    rows,
    summary: {
      n: scored.length,
      medianAbsErrorPct: {
        shadow: medianOf(scored.map((r) => Math.abs(r.errorPct.shadow!))),
        fridayClose: medianOf(scored.map((r) => Math.abs(r.errorPct.fridayClose!))),
        perpOnly: medianOf(withPerp.map((r) => Math.abs(r.errorPct.perpOnly!))),
      },
      beatsFridayClose: beat,
      beatsPerpOnly: withPerp.length
        ? beatRate(
            withPerp.map((r) => r.errorPct.shadow!),
            withPerp.map((r) => r.errorPct.perpOnly!),
          )
        : null,
      band95: { n: banded.length, covered: banded.filter((r) => r.inBand95).length, coverage },
      sourceBand: { n: scored.length, covered: scored.filter((r) => r.inSourceBand).length },
      verdict: passVerdict(beat, coverage),
    },
    loans: loanCheck,
  };
}

interface TonightRow {
  asset: string;
  protocol: "kamino" | "jupiter";
  marketId: string;
  market: string;
  frozen: number;
  print: number | null;
  band95: { lo: number; hi: number } | null;
  noCall: string | null;
}

/**
 * Every loan in the recorder's last snapshot before the cut-off, restated at tonight's first prints
 * (each leg at its own market's print; Jupiter Lend at T1, Kamino at T2) and checked against the
 * weekend-safe LTV from tonight's band: the band low on collateral legs, the band high on stock
 * debt legs. Health scales with the collateral and debt factors; a loan is over the weekend-safe
 * LTV when its health at the band edges is under 1, and held to it, its health at the print is
 * health at print / health at band edges.
 */
function tonightLoans(cutoff: string, rows: TonightRow[]) {
  const snap = loansAtCutoff(cutoff);
  if (!snap) return null;
  const key = (protocol: string, market: string, asset: string) =>
    protocol === "jupiter" ? `jupiter:${asset}` : `kamino:${market}:${asset}`;
  const byKey = new Map(rows.map((r) => [key(r.protocol, r.marketId, r.asset), r]));
  const tickerOf = (leg: { asset?: string | null; symbol?: string }) =>
    leg.asset ?? (leg.symbol && /x$/.test(leg.symbol) ? leg.symbol.slice(0, -1) : null);
  type Acc = {
    loans: number;
    debtUsd: number;
    pending: number;
    overSafe: { loans: number; debtUsd: number };
    liquidatable: { loans: number; debtUsd: number; avoidedLoans: number; avoidedDebtUsd: number };
    badDebtUsd: number;
    badDebtAvoidedUsd: number;
  };
  const acc = new Map<string, Acc>();
  const accounts: Array<{
    account: string;
    protocol: string;
    market: string;
    debtUsd: number;
    healthNow: number;
    healthAtBandEdge: number | null;
    healthAtPrint: number | null;
    liquidatable: boolean | null;
    avoided: boolean | null;
  }> = [];
  for (const [protocol, part] of Object.entries(snap.data.protocols)) {
    for (const l of part.rows) {
      const lb = Number(l.liquidation_borrow_usd);
      const d = Number(l.bf_adjusted_debt_usd);
      if (!(lb > 0) || !(d > 0)) continue;
      const legs = (
        xs: Array<{
          asset?: string | null;
          symbol?: string;
          market_value_usd?: string;
          valueUsd?: string;
        }>,
      ) =>
        xs.map((x) => ({
          v: Number(x.market_value_usd ?? x.valueUsd ?? 0),
          r: (() => {
            const t = tickerOf(x);
            return t ? (byKey.get(key(protocol, l.market, t)) ?? null) : null;
          })(),
          stock: tickerOf(x) !== null,
        }));
      const col = legs(l.collateral as never);
      const dbt = legs(l.debt as never);
      if (!col.some((c) => c.stock && c.r)) continue; // no stock leg with a call tonight
      const name = protocol === "jupiter" ? "Jupiter Lend" : (l.extra?.market_name ?? l.market);
      const a = acc.get(name) ?? {
        loans: 0,
        debtUsd: 0,
        pending: 0,
        overSafe: { loans: 0, debtUsd: 0 },
        liquidatable: { loans: 0, debtUsd: 0, avoidedLoans: 0, avoidedDebtUsd: 0 },
        badDebtUsd: 0,
        badDebtAvoidedUsd: 0,
      };
      acc.set(name, a);
      a.loans++;
      a.debtUsd += d;
      const factor = (ls: typeof col, pick: (r: TonightRow) => number | null) => {
        const tot = ls.reduce((s, x) => s + x.v, 0);
        if (!(tot > 0)) return 1;
        let moved = 0;
        for (const x of ls) {
          if (!x.r) {
            moved += x.v;
            continue;
          }
          const p = pick(x.r);
          if (p === null) return null;
          moved += x.v * (p / x.r.frozen);
        }
        return moved / tot;
      };
      const h = lb / d;
      const cLo = factor(col, (r) =>
        r.noCall || !r.band95 ? r.frozen : Math.min(r.frozen, r.band95.lo),
      );
      const dHi = factor(dbt, (r) =>
        r.noCall || !r.band95 ? r.frozen : Math.max(r.frozen, r.band95.hi),
      );
      const hEdge = cLo !== null && dHi !== null ? (h * cLo) / dHi : null;
      const cP = factor(col, (r) => r.print);
      const dP = factor(dbt, (r) => r.print);
      const hPrint = cP !== null && dP !== null ? (h * cP) / dP : null;
      const over = hEdge !== null && hEdge < 1;
      if (over) {
        a.overSafe.loans++;
        a.overSafe.debtUsd += d;
      }
      if (hPrint === null) {
        a.pending++;
        if (over)
          accounts.push({
            account: l.account,
            protocol,
            market: name,
            debtUsd: d,
            healthNow: h,
            healthAtBandEdge: hEdge,
            healthAtPrint: null,
            liquidatable: null,
            avoided: null,
          });
        continue;
      }
      const liq = hPrint < 1;
      // held to the weekend-safe LTV: debt scaled by hEdge, so health at the print divides by it
      const hCapped = over && hEdge ? hPrint / hEdge : hPrint;
      const avoided = liq && hCapped >= 1;
      if (liq) {
        a.liquidatable.loans++;
        a.liquidatable.debtUsd += d;
        if (avoided) {
          a.liquidatable.avoidedLoans++;
          a.liquidatable.avoidedDebtUsd += d;
        }
      }
      // bad debt: debt beyond the collateral's full value at the print
      const colV = Number(l.deposited_value_usd) * (cP ?? 1);
      const debtV = d * (dP ?? 1);
      const short = Math.max(0, debtV - colV);
      a.badDebtUsd += short;
      const shortCapped = over && hEdge ? Math.max(0, debtV * hEdge - colV) : short;
      a.badDebtAvoidedUsd += short - shortCapped;
      if (over || liq)
        accounts.push({
          account: l.account,
          protocol,
          market: name,
          debtUsd: d,
          healthNow: h,
          healthAtBandEdge: hEdge,
          healthAtPrint: hPrint,
          liquidatable: liq,
          avoided,
        });
    }
  }
  return {
    snapshot: `research/.cache/track/loans/${snap.file} (recorder /api/loans, saved ${snap.data.savedAt})`,
    loanMinutes: Object.fromEntries(
      Object.entries(snap.data.protocols).map(([p, v]) => [
        p,
        v.snapshots.find((x) => x.protocol === p)?.minute ?? null,
      ]),
    ),
    byMarket: Object.fromEntries(acc),
    accounts: accounts.sort((x, y) => y.debtUsd - x.debtUsd).slice(0, 50),
  };
}

// ------------------------------------------------------------------ main

async function main() {
  if (process.argv[2] === "snapshot-loans") return snapshotLoans();
  const gaps = readOut<{
    stocks: Record<string, { gaps: Array<[string, string, string, number]> }>;
  }>("gaps.json");
  const gapsByTicker = new Map(
    Object.entries(gaps.stocks).map(([t, s]) => [
      t,
      s.gaps.map(([close, , kind, logGap]) => ({ close, kind, logGap })),
    ]),
  );
  const rows: Row[] = [];
  for (const a of ASSETS) {
    if (a.treasuryModel || !RESERVES[a.ticker]) continue;
    await historyFor(a, gapsByTicker.get(a.ticker) ?? [], rows);
    console.log(`${a.ticker}: ${rows.filter((r) => r.ticker === a.ticker).length} market-weekends`);
  }
  rows.sort(
    (a, b) =>
      a.close.localeCompare(b.close) ||
      a.ticker.localeCompare(b.ticker) ||
      a.market.localeCompare(b.market),
  );
  score(rows, gapsByTicker);
  const xs = rows.filter((r) => r.market === "xstocks");
  const sentora = rows.filter((r) => r.market === "sentora");
  const loans = loanOutcomes(rows);
  const live = await tonight(rows);
  const zCut = sortedAsc(
    xs.filter((r) => r.f.cutoff !== null).map((r) => Math.log(r.y / r.f.cutoff!) / r.sigma),
  );
  const zPre = sortedAsc(
    xs.filter((r) => r.f.preopen !== null).map((r) => Math.log(r.y / r.f.preopen!) / r.sigma),
  );
  const printLag = medianOf(xs.map((r) => r.printHoursAfterT2));
  const ltvByMarket = await marketLtvs(rows);
  const out = {
    meta: {
      script: SCRIPT,
      generatedAt: new Date().toISOString(),
      judge:
        "The lending oracle's own first print after the freeze: Kamino reserve history (api.kamino.finance /kamino-market/{market}/reserves/{reserve}/metrics/history, hourly assetPriceUSD), first hourly value after the Sunday 19:15 ET cut-off that differs from the frozen price. Tonight: the recorder's minute oracle readings (first print per market, /api/forecast/reconcile).",
      method: [
        "Rows: every weekend and long weekend since 2025-06-30 for each stock in Kamino's xStocks market (headline) and Sentora xStocks market (robustness), where the reserve held one price from Saturday 00:00 ET through the cut-off. Weekends where it did not, or that had no print by Monday 16:00 ET, are listed in skipped.",
        "Ratios: every price is divided by the frozen oracle price, so the Token-2022 multiplier cancels. y = print / frozen.",
        "Shadow forecast (history): token-market proxy, reserve-weighted median of hourly closes across each wrapper's Solana pools (CoinGecko onchain OHLCV, as calibration.ts), as a ratio to the same proxy at the Friday close: f = token(t) / token(close). Horizons: cutoff = the candle ending Sunday 19:00 ET (the called shot locks at 19:15 ET); preopen = the candle ending Monday 09:00 ET. A missing candle falls back up to 3 hours. Equity perps have no history on CoinGecko, so the history is token-only and the perp-only baseline is null.",
        "Friday close baseline: the frozen oracle price itself (f = 1). It is the Friday close as the lending market holds it.",
        "Errors: ln(print / forecast). Beat rate: share of stock-weekends where |shadow error| < |Friday close error|.",
        "95% band: forecast x exp(sigma x z) at z's 2.5% and 97.5% quantiles, z = standardized errors ln(y/f)/sigma of weekends that closed before this one (expanding window, all stocks pooled, same market and horizon; built once 100 earlier rows exist). sigma = std of the stock's weekend gaps before this weekend (research/out/gaps.json). Nothing is fit on the weekend it scores.",
        "CRPS (% log points, lower is better): the shadow's band distribution (the same earlier z), the Friday close as a point (CRPS = absolute error), and the Friday close with the stock's earlier weekend gaps as its distribution.",
        "Weekend-safe LTV: liquidation LTV x min(1, band low / frozen). A loan at or under it at the frozen price stays under its liquidation LTV unless the print lands below the band. With mixed collateral only the stock's share s moves: liqLtv x (1 - s + s x min(1, band low)).",
        "Bad debt avoided (recorded loans, Nov NVDAx and tonight): each loan's last state before the print restated at the print, with and without being held to its weekend-safe LTV; liquidatable when LTV at the print passes its liquidation LTV, bad debt = debt x (1 - 1/LTV) when LTV passes 1.",
        "Tonight is held out: scored with the history's error distribution only, never added to it. Jupiter Lend rows (print 45 minutes after the cut-off) use the preopen distribution; Kamino rows (print at T2) the cutoff one.",
      ],
      passBar: PASS_BAR,
      historyRows: rows.length,
      printHoursAfterT2Median: printLag,
      attribution:
        "Data by CoinGecko API (pool candles). Oracle prints: Kamino API and Solana. Forecast, band, scores and LTVs are Unfreeze's computations, not CoinGecko fields.",
      disclaimer: "Measures risk; not financial advice.",
    },
    headline: {
      market: KAMINO_MARKETS.xstocks.name,
      cutoff: summarize(xs, "cutoff"),
      preopen: summarize(xs, "preopen"),
    },
    sentora: { cutoff: summarize(sentora, "cutoff"), preopen: summarize(sentora, "preopen") },
    events: Object.entries(EVENTS).map(([close, label]) => ({
      weekend: close,
      label,
      rows: rows.filter((r) => r.close === close).map(compactRow),
    })),
    byStock: { cutoff: byStock(xs, "cutoff"), preopen: byStock(xs, "preopen") },
    errorQuantiles: {
      note: "z = ln(print / forecast) / sigma, xStocks market, all history; tonight's bands use these.",
      cutoff: {
        n: zCut.length,
        q025: zCut.length ? quantileOf(zCut, 0.025) : null,
        q50: zCut.length ? quantileOf(zCut, 0.5) : null,
        q975: zCut.length ? quantileOf(zCut, 0.975) : null,
      },
      preopen: {
        n: zPre.length,
        q025: zPre.length ? quantileOf(zPre, 0.025) : null,
        q50: zPre.length ? quantileOf(zPre, 0.5) : null,
        q975: zPre.length ? quantileOf(zPre, 0.975) : null,
      },
    },
    sigmaNow: Object.fromEntries(
      [...gapsByTicker.entries()].map(([t, g]) => [
        t,
        std(g.filter((x) => x.kind !== "H").map((x) => x.logGap)),
      ]),
    ),
    ltvByMarket,
    loans,
    tonight: live,
    skipped,
    rowColumns: [
      "ticker",
      "market",
      "close",
      "printAt",
      "y",
      "fCutoff",
      "fPreopen",
      "bandCutoffLo",
      "bandCutoffHi",
      "liqLtv",
      "maxLtv",
      "sigma",
      "openGap",
    ],
    rows: rows.map((r) => [
      r.ticker,
      r.market,
      r.close,
      r.printAt,
      r.y,
      r.f.cutoff,
      r.f.preopen,
      r.band.cutoff?.lo ?? null,
      r.band.cutoff?.hi ?? null,
      r.liqLtv,
      r.maxLtv,
      r.sigma,
      r.openGap,
    ]),
  };
  writeOut("track-record.json", out);
  writeWebData(out);
  charts(xs);
}

/**
 * Each stock's max and liquidation LTV per lending market: Kamino's from the reserve's latest
 * scored weekend (reserve history), Jupiter Lend's from its vault list (collateralFactor and
 * liquidationThreshold, per mille; the USDC vault when there are several).
 */
async function marketLtvs(rows: Row[]) {
  const out: Record<
    string,
    Record<string, { maxLtv: number; liqLtv: number; source: string }>
  > = {};
  for (const r of rows) {
    const name = KAMINO_MARKETS[r.market].name;
    (out[r.ticker] ??= {})[name] = {
      maxLtv: r.maxLtv,
      liqLtv: r.liqLtv,
      source: `Kamino reserve history, weekend of ${r.close}`,
    };
  }
  const day = new Date().toISOString().slice(0, 10);
  try {
    const vaults = await fetchJsonCached<
      Array<{
        id: number;
        supplyToken?: { symbol?: string };
        borrowToken?: { symbol?: string };
        collateralFactor: number;
        liquidationThreshold: number;
      }>
    >("https://api.jup.ag/lend/v1/borrow/vaults", { cacheKey: `jup/vaults-${day}` });
    for (const v of vaults.sort((a, b) => a.id - b.id)) {
      const sym = v.supplyToken?.symbol ?? "";
      const t = sym.endsWith("x") ? sym.slice(0, -1) : null;
      if (!t || !RESERVES[t]) continue;
      const cur = out[t]?.["Jupiter Lend"];
      if (cur && v.borrowToken?.symbol !== "USDC") continue;
      (out[t] ??= {})["Jupiter Lend"] = {
        maxLtv: v.collateralFactor / 1000,
        liqLtv: v.liquidationThreshold / 1000,
        source: `api.jup.ag/lend/v1/borrow/vaults, vault ${v.id} (${sym}/${v.borrowToken?.symbol ?? "?"}), ${day}`,
      };
    }
  } catch (err) {
    console.warn(`Jupiter vaults not read: ${(err as Error).message}`);
  }
  return out;
}

function compactRow(r: Row) {
  return {
    ticker: r.ticker,
    market: r.market,
    y: r.y,
    printAt: r.printAt,
    fCutoff: r.f.cutoff,
    fPreopen: r.f.preopen,
    band: r.band.cutoff,
    errorPct: {
      shadow: r.f.cutoff ? Math.log(r.y / r.f.cutoff) * 100 : null,
      fridayClose: Math.log(r.y) * 100,
    },
  };
}

/** The compact copy the web app reads (Called-shot track record, asset page and Lender view). */
function writeWebData(
  out: Record<string, unknown> & {
    headline: { cutoff: ReturnType<typeof summarize>; preopen: ReturnType<typeof summarize> };
  },
) {
  const o = out as never as {
    meta: { generatedAt: string; historyRows: number };
    headline: {
      market: string;
      cutoff: ReturnType<typeof summarize>;
      preopen: ReturnType<typeof summarize>;
    };
    byStock: {
      cutoff: Record<
        string,
        {
          n: number;
          medianAbsErrorPct: { shadow: number | null; fridayClose: number | null };
          beatsFridayClose: number | null;
          band95: { coverage: number | null; n: number };
          ltv: unknown;
        }
      >;
    };
    errorQuantiles: unknown;
    sigmaNow: Record<string, number>;
    ltvByMarket: unknown;
    loans: unknown;
    tonight: unknown;
  };
  const web = {
    generatedAt: o.meta.generatedAt,
    script: SCRIPT,
    dataset: "research/out/track-record.json",
    market: o.headline.market,
    headline: o.headline,
    byStock: o.byStock.cutoff,
    errorQuantiles: o.errorQuantiles,
    sigma: o.sigmaNow,
    ltvByMarket: o.ltvByMarket,
    loans: o.loans,
    tonight: o.tonight,
  };
  const file = join(REPO_DIR, "apps/web/src/data/track-record.json");
  writeFileSync(file, `${JSON.stringify(roundDeep(web, 6), null, 2)}\n`);
  console.log("wrote apps/web/src/data/track-record.json");
}

function charts(xs: Row[]) {
  const weekends = [...new Set(xs.map((r) => r.close))].sort();
  const t0 = Date.parse(`${weekends[0]}T00:00:00Z`);
  const day = (d: string) => (Date.parse(`${d}T00:00:00Z`) - t0) / 86_400_000;
  const med = (h: Horizon | "frozen") =>
    weekends
      .map((w) => {
        const rs = xs.filter(
          (r) => r.close === w && (h === "frozen" ? r.f.cutoff !== null : r.f[h] !== null),
        );
        const m = medianOf(
          rs.map((r) => Math.abs(Math.log(h === "frozen" ? r.y : r.y / r.f[h]!)) * 100),
        );
        return [day(w), m ?? NaN] as [number, number];
      })
      .filter((p) => Number.isFinite(p[1]));
  const panels: Panel[] = [
    {
      title: "Median |error| vs the first oracle print, by weekend (Kamino xStocks)",
      xLabel: "weekend",
      yLabel: "median |ln(print / forecast)|, %",
      series: [
        { name: "Friday close (frozen oracle)", color: COLORS.oracle, points: med("frozen") },
        { name: "shadow at the cut-off", color: COLORS.shadow, points: med("cutoff") },
        { name: "shadow before the open", color: COLORS.band, dash: "4 3", points: med("preopen") },
      ],
      xFormat: (x) => new Date(t0 + x * 86_400_000).toISOString().slice(2, 7),
      yFormat: (y) => `${y}%`,
    },
  ];
  writeChart(
    "track-record.svg",
    chart({
      title: "Track record: shadow price against the oracle's own reopen print",
      subtitle: "Every weekend since July 2025; bands built only from earlier weekends",
      panels,
      script: SCRIPT,
      coingecko: true,
    }),
  );
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
