// Calibration of the shadow price against the reference price at each checkpoint, by hours to go.
// For every past weekend with Solana pool history, every hourly shadow observation S taken h hours
// before a checkpoint is scored against the reference R at that checkpoint:
//   z = ln(R / S) / sigma_stock
// where sigma_stock is the stock's own ten-year Friday-close to Monday-open volatility (gaps.json),
// so stocks can be pooled. The engine's probability model uses the empirical distribution F of z in
// each hours-to-checkpoint bucket: P(R < p*) = F(ln(p* / S) / sigma).
// Run: node --env-file=.env research/scripts/calibration.ts
// Output: research/out/calibration.json, research/charts/calibration-*.svg
import { ASSETS, type Asset } from "../lib/assets.ts";
import { loadBars } from "../lib/bars.ts";
import { readOut, scriptPath, writeChart, writeOut } from "../lib/common.ts";
import { loadPools, loadPoolSeries, shadowAt, type PoolSeries } from "../lib/pools.ts";
import { ecdf, fitStudentT, mean, median, quantileSorted, sorted, std } from "../lib/stats.ts";
import { chart, COLORS, type Panel } from "../lib/svg.ts";
import { addDays, HOUR, isoUtc, nyToUtc } from "../lib/time.ts";
import { closures } from "./gaps.ts";

const SCRIPT = scriptPath(import.meta.url);
/** xStocks launched on Solana on 2025-06-30. */
const HISTORY_FROM = "2025-06-30";

export const BUCKETS: Array<[number, number]> = [
  [0, 1],
  [1, 2],
  [2, 4],
  [4, 8],
  [8, 16],
  [16, 24],
  [24, 36],
  [36, 48],
  [48, 66],
];

type Checkpoint = "T1" | "T2";

interface Obs {
  ticker: string;
  weekend: string; // last close date, identifies the weekend across stocks
  checkpoint: Checkpoint;
  h: number;
  z: number;
  errShadow: number; // ln(R/S)
  errFrozen: number; // ln(R/O)
  sources: number;
}

interface WeekendRow {
  ticker: string;
  close: string;
  open: string;
  kind: string;
  gap: number; // ln(R2 / C)
  frozenVsClose: number; // ln(O / C)
  t1Ref: number | null; // ln(R1 / C)
  shadowLow: number | null; // ln(min hourly low during freeze / C)
  shadowHigh: number | null;
  hours: number;
}

function bucketOf(h: number): number {
  return BUCKETS.findIndex(([lo, hi]) => h >= lo && h < hi);
}

async function weekendsFor(a: Asset, sigma: number, obs: Obs[], rows: WeekendRow[]) {
  const bars = await loadBars(a.ticker);
  const barByDate = new Map(bars.map((b) => [b.date, b]));
  const ws = closures(bars).filter((g) => g.kind !== "midweek-holiday" && g.close >= HISTORY_FROM);
  if (!ws.length) return;
  const pools = await loadPools(a);
  if (!pools.length) return;
  const fromMs = nyToUtc(ws[0]!.close, 12);
  const toMs = nyToUtc(ws[ws.length - 1]!.open, 12);
  const series = await loadPoolSeries(a, pools, "hour", fromMs, toMs);
  for (const w of ws) {
    const closeBar = barByDate.get(w.close);
    const openBar = barByDate.get(w.open);
    if (!closeBar || !openBar) continue;
    const C = closeBar.close - openBar.div; // dividend-adjusted, as in gaps.ts
    const R2 = openBar.open;
    const tClose = nyToUtc(w.close, closeHour(w.close));
    const tFreeze = nyToUtc(w.close, 20);
    const T2 = nyToUtc(w.open, 9, 30);
    const T1 = nyToUtc(addDays(w.open, -1), 20);
    // Anchor: token price in the last regular-session hour (the candle ending at the close), so the
    // proxy is per share by construction (any multiplier or constant basis cancels). If that candle
    // is missing or sits more than 3% from the median of the last three session hours, use that median.
    const last = shadowAt(series, tClose / 1000 - 3600);
    const recent = [1, 2, 3].map((k) => shadowAt(series, tClose / 1000 - k * 3600)?.price).filter((x): x is number => x != null);
    if (!recent.length) {
      excluded.push({ ticker: a.ticker, close: w.close, reason: "no pool trade in the last three session hours" });
      continue;
    }
    const recentMedian = median(recent);
    const anchor = last && Math.abs(Math.log(last.price / recentMedian)) <= 0.03 ? last.price : recentMedian;
    const toShare = (p: number) => (C * p) / anchor;
    const frozen = shadowAt(series, tFreeze / 1000 - 3600) ?? firstShadow(series, tFreeze / 1000 - 3600, -1, 3);
    if (!frozen) {
      excluded.push({ ticker: a.ticker, close: w.close, reason: "no pool trade in the four hours before the freeze" });
      continue;
    }
    if (Math.abs(Math.log(toShare(frozen.price) / C)) > 0.15) {
      excluded.push({ ticker: a.ticker, close: w.close, reason: "token price at the freeze more than 15% from the close (bad anchor)" });
      continue;
    }
    const O = toShare(frozen.price);
    const t1Candle = shadowAt(series, T1 / 1000);
    const R1 = t1Candle ? toShare(t1Candle.price) : null;
    let lo = Infinity;
    let hi = -Infinity;
    let hours = 0;
    for (let t = tFreeze; t + HOUR <= T2; t += HOUR) {
      const s = shadowAt(series, t / 1000);
      const sl = shadowAt(series, t / 1000, "low");
      const sh = shadowAt(series, t / 1000, "high");
      if (sl) lo = Math.min(lo, toShare(sl.price));
      if (sh) hi = Math.max(hi, toShare(sh.price));
      if (!s) continue;
      hours++;
      const S = toShare(s.price);
      const end = t + HOUR; // the candle's close is the price at its end
      const h2 = (T2 - end) / HOUR;
      obs.push({ ticker: a.ticker, weekend: w.close, checkpoint: "T2", h: h2, z: Math.log(R2 / S) / sigma, errShadow: Math.log(R2 / S), errFrozen: Math.log(R2 / O), sources: s.sources });
      if (R1 != null && end <= T1) {
        const h1 = (T1 - end) / HOUR;
        obs.push({ ticker: a.ticker, weekend: w.close, checkpoint: "T1", h: h1, z: Math.log(R1 / S) / sigma, errShadow: Math.log(R1 / S), errFrozen: Math.log(R1 / O), sources: s.sources });
      }
    }
    rows.push({
      ticker: a.ticker,
      close: w.close,
      open: w.open,
      kind: w.kind,
      gap: Math.log(R2 / C),
      frozenVsClose: Math.log(O / C),
      t1Ref: R1 != null ? Math.log(R1 / C) : null,
      shadowLow: Number.isFinite(lo) ? Math.log(lo / C) : null,
      shadowHigh: Number.isFinite(hi) ? Math.log(hi / C) : null,
      hours,
    });
  }
}

/** Regular-session close hour (ET): 13:00 on the day after Thanksgiving, Dec 24 and Jul 3. */
function closeHour(date: string): number {
  const md = date.slice(5);
  if (md === "12-24" || md === "07-03") return 13;
  const [y] = date.split("-").map(Number) as [number];
  // fourth Thursday of November, then the Friday after it
  const nov1 = new Date(Date.UTC(y, 10, 1)).getUTCDay();
  const thanksgiving = 1 + ((4 - nov1 + 7) % 7) + 21;
  if (date === `${y}-11-${String(thanksgiving + 1).padStart(2, "0")}`) return 13;
  return 16;
}

const excluded: Array<{ ticker: string; close: string; reason: string }> = [];

function firstShadow(series: PoolSeries[], ts: number, dir: 1 | -1, maxSteps: number) {
  for (let k = 0; k <= maxSteps; k++) {
    const s = shadowAt(series, ts + dir * k * 3600);
    if (s) return s;
  }
  return null;
}

const LEVELS = Array.from({ length: 99 }, (_, i) => (i + 1) / 100);

function bucketStats(list: Obs[]) {
  const zs = sorted(list.map((o) => o.z));
  const t = fitStudentT(zs);
  const weekends = new Set(list.map((o) => `${o.ticker}:${o.weekend}`));
  return {
    n: zs.length,
    nWeekends: new Set(list.map((o) => o.weekend)).size,
    nStockWeekends: weekends.size,
    lowSample: zs.length < 100,
    mean: mean(zs),
    std: std(zs),
    min: zs[0] ?? null,
    max: zs[zs.length - 1] ?? null,
    /** z quantiles at 1%..99% (index i = level (i+1)/100). */
    quantiles: zs.length ? LEVELS.map((q) => quantileSorted(zs, q)) : [],
    tFit: { df: t.df, loc: t.loc, scale: t.scale },
    medianAbsErrShadowPct: median(list.map((o) => Math.abs(o.errShadow))) * 100,
    medianAbsErrFrozenPct: median(list.map((o) => Math.abs(o.errFrozen))) * 100,
  };
}

/** Leave-one-weekend-out reliability: is a 10% event hit about one time in ten? */
function reliability(list: Obs[]) {
  const levels = [0.02, 0.05, 0.1, 0.2, 0.5, 0.8, 0.9, 0.95, 0.98];
  const byBucket = new Map<number, Obs[]>();
  for (const o of list) {
    const b = bucketOf(o.h);
    if (b < 0) continue;
    if (!byBucket.has(b)) byBucket.set(b, []);
    byBucket.get(b)!.push(o);
  }
  // hits[weekend][level] counts, so a weekend-block bootstrap can resample them
  const perWeekend = new Map<string, { n: number; hits: number[]; pit: number[] }>();
  for (const [, obsB] of byBucket) {
    const weekends = [...new Set(obsB.map((o) => o.weekend))];
    for (const w of weekends) {
      const train = sorted(obsB.filter((o) => o.weekend !== w).map((o) => o.z));
      if (train.length < 20) continue;
      const qs = levels.map((l) => quantileSorted(train, l));
      const rec = perWeekend.get(w) ?? { n: 0, hits: levels.map(() => 0), pit: Array(10).fill(0) as number[] };
      for (const o of obsB.filter((x) => x.weekend === w)) {
        rec.n++;
        levels.forEach((_, i) => {
          if (o.z < (qs[i] as number)) rec.hits[i]!++;
        });
        const pit = ecdf(train, o.z);
        rec.pit[Math.min(9, Math.floor(pit * 10))]!++;
      }
      perWeekend.set(w, rec);
    }
  }
  const recs = [...perWeekend.values()];
  const n = recs.reduce((s, r) => s + r.n, 0);
  const rates = levels.map((_, i) => recs.reduce((s, r) => s + (r.hits[i] as number), 0) / n);
  // weekend-block bootstrap for a 90% interval on each rate
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const boots: number[][] = levels.map(() => []);
  for (let b = 0; b < 1000; b++) {
    let nn = 0;
    const hh = levels.map(() => 0);
    for (let k = 0; k < recs.length; k++) {
      const r = recs[Math.floor(rnd() * recs.length)]!;
      nn += r.n;
      r.hits.forEach((x, i) => (hh[i]! += x));
    }
    hh.forEach((x, i) => boots[i]!.push(x / nn));
  }
  const pit = Array(10).fill(0) as number[];
  for (const r of recs) r.pit.forEach((x, i) => (pit[i]! += x));
  return {
    n,
    nWeekends: recs.length,
    levels: levels.map((l, i) => {
      const s = sorted(boots[i]!);
      return { predicted: l, observed: rates[i], interval90: [quantileSorted(s, 0.05), quantileSorted(s, 0.95)] };
    }),
    pitDeciles: pit.map((c) => c / n),
  };
}

async function main() {
  const gaps = readOut<{ stocks: Record<string, { sigma: number; n: number }> }>("gaps.json");
  const obs: Obs[] = [];
  const rows: WeekendRow[] = [];
  for (const a of ASSETS) {
    if (a.treasuryModel) continue; // treasury collateral uses the coin model, not token pools
    const sigma = gaps.stocks[a.ticker]?.sigma;
    if (!sigma) continue;
    await weekendsFor(a, sigma, obs, rows);
    console.log(`${a.ticker}: ${rows.filter((r) => r.ticker === a.ticker).length} weekends, ${obs.filter((o) => o.ticker === a.ticker).length} obs`);
  }
  if (process.env.DEBUG) for (const o of obs) if (Math.abs(o.z) > 6) console.log("extreme", JSON.stringify(o));
  const out: Record<string, unknown> = {};
  const rel: Record<string, unknown> = {};
  for (const cp of ["T1", "T2"] as Checkpoint[]) {
    const list = obs.filter((o) => o.checkpoint === cp);
    out[cp] = {
      buckets: BUCKETS.map(([lo, hi]) => {
        const l = list.filter((o) => o.h >= lo && o.h < hi);
        return { hMin: lo, hMax: hi, ...bucketStats(l) };
      }).filter((b) => b.n > 0),
      byStock: Object.fromEntries(
        ASSETS.filter((a) => list.some((o) => o.ticker === a.ticker)).map((a) => [
          a.ticker,
          BUCKETS.map(([lo, hi]) => {
            const l = list.filter((o) => o.ticker === a.ticker && o.h >= lo && o.h < hi);
            return {
              hMin: lo,
              hMax: hi,
              n: l.length,
              medianAbsErrShadowPct: l.length ? median(l.map((o) => Math.abs(o.errShadow))) * 100 : null,
              medianAbsErrFrozenPct: l.length ? median(l.map((o) => Math.abs(o.errFrozen))) * 100 : null,
            };
          }),
        ]),
      ),
    };
    rel[cp] = reliability(list);
  }
  writeOut("calibration.json", {
    meta: {
      script: SCRIPT,
      generatedAt: new Date().toISOString(),
      history: { from: HISTORY_FROM, weekends: new Set(rows.map((r) => r.close)).size, stockWeekends: rows.length },
      method: [
        "Shadow proxy S: reserve-weighted (capped $2M) median of hourly closes across each wrapper's Solana pools quoted in USDC/USDT/SOL/PYUSD/USDG with at least $25k reserve (CoinGecko /onchain/networks/solana/tokens/{mint}/pools and /pools/{pool}/ohlcv/hour). A pool with no trade in the hour is stale and dropped. Token markets only: perp tickers have no history.",
        "Per share by construction: S = C x token(t) / token(15:00-16:00 ET Friday candle), where C is the last regular close (dividend-adjusted as in gaps.json). Any multiplier or constant basis cancels.",
        "Anomalies: each pool's candles pass a Hampel filter (a close more than max(3%, 5 MAD) from the median of its six neighbours is dropped; lows/highs at max(5%, 8 MAD)). A weekend is excluded (excludedWeekends) when the anchor is missing or the token price at the freeze sits more than 15% from the close.",
        "Frozen price O: the shadow proxy at the Friday 20:00 ET freeze (the lending oracle holds its last after-hours value).",
        "T2 reference R2: the official regular-session open (daily bars). T1 reference R1: the shadow proxy in the first hour after Sunday 20:00 ET (overnight session reopens); a proxy, because no historical overnight-session prints are available.",
        "z = ln(R / S) / sigma_stock, sigma_stock from gaps.json (ten-year weekend gap std). h = hours from the end of the candle to the checkpoint.",
        "Buckets pool all stocks. quantiles[i] is the (i+1)% quantile of z. Under 100 observations is marked lowSample; tFit is a Student-t fit to the same z.",
        "Observations within one weekend are strongly correlated: nWeekends is the effective sample size.",
        "Reliability: leave-one-weekend-out. For each weekend and bucket, F is rebuilt from the other weekends; an event predicted at level p is z < F^-1(p). observed should sit near predicted; interval90 is a weekend-block bootstrap.",
      ],
      buckets: BUCKETS,
      sigmaByStock: Object.fromEntries(Object.entries(gaps.stocks).map(([k, v]) => [k, v.sigma])),
    },
    checkpoints: out,
    reliability: rel,
    excludedWeekends: excluded,
    weekends: rows,
  });
  // Engine-shaped error distribution: @unfreeze/engine ErrorDistribution { buckets: number[][] } over its
  // HOUR_BUCKETS [0,2) [2,6) [6,12) [12,24) [24,48) [48,inf), each compressed to 500 quantile points
  // (sorted), with the real sample sizes alongside.
  const ENGINE_BUCKETS = [0, 2, 6, 12, 24, 48];
  const engineOut: Record<string, unknown> = {};
  for (const cp of ["T1", "T2"] as Checkpoint[]) {
    const list = obs.filter((o) => o.checkpoint === cp);
    const groups = ENGINE_BUCKETS.map((lo, i) => {
      const hi = ENGINE_BUCKETS[i + 1] ?? Infinity;
      return list.filter((o) => o.h >= lo && o.h < hi);
    });
    engineOut[cp] = {
      buckets: groups.map((g) => {
        const zs = sorted(g.map((o) => o.z));
        if (!zs.length) return [];
        const k = Math.min(500, zs.length);
        return Array.from({ length: k }, (_, i) => quantileSorted(zs, k === 1 ? 0.5 : i / (k - 1)));
      }),
      sampleSize: groups.map((g) => g.length),
      weekends: groups.map((g) => new Set(g.map((o) => o.weekend)).size),
    };
  }
  writeOut(
    "error-distribution.json",
    {
      meta: {
        script: SCRIPT,
        generatedAt: new Date().toISOString(),
        note: "Drop-in for @unfreeze/engine ErrorDistribution: checkpoints.<T1|T2>.buckets[b] is the sorted z sample of engine bucket b (compressed to at most 500 evenly spaced quantiles, min and max kept). Show sampleSize[b] (observations) and weekends[b] (effective sample) as the sample size, not the array length. Method: research/out/calibration.json meta.method.",
        hourBuckets: ENGINE_BUCKETS,
        sigmaByStock: Object.fromEntries(Object.entries(gaps.stocks).map(([k, v]) => [k, v.sigma])),
      },
      checkpoints: engineOut,
    },
    4,
  );
  charts(out as Record<Checkpoint, { buckets: Array<ReturnType<typeof bucketStats> & { hMin: number; hMax: number }> }>, rel as Record<Checkpoint, ReturnType<typeof reliability>>);
}

function charts(
  out: Record<Checkpoint, { buckets: Array<ReturnType<typeof bucketStats> & { hMin: number; hMax: number }> }>,
  rel: Record<Checkpoint, ReturnType<typeof reliability>>,
) {
  const errPanels: Panel[] = (["T1", "T2"] as Checkpoint[]).map((cp) => {
    const b = out[cp].buckets;
    const mid = (x: { hMin: number; hMax: number }) => (x.hMin + x.hMax) / 2;
    return {
      title: `${cp}: median absolute error vs hours to go`,
      xLabel: "hours before the checkpoint",
      yLabel: "median |ln(R/price)|, %",
      series: [
        { name: "shadow", color: COLORS.shadow, points: b.map((x) => [mid(x), x.medianAbsErrShadowPct] as [number, number]) },
        { name: "frozen oracle", color: COLORS.oracle, points: b.map((x) => [mid(x), x.medianAbsErrFrozenPct] as [number, number]) },
      ],
      xFormat: (x) => `${x}h`,
      yFormat: (y) => `${y}%`,
    };
  });
  writeChart(
    "calibration-error.svg",
    chart({ title: "Shadow price vs frozen price, error at the unfreeze", subtitle: "Past weekends since July 2025, all covered xStocks pooled", panels: errPanels, script: SCRIPT, coingecko: true }),
  );
  const relPanels: Panel[] = (["T1", "T2"] as Checkpoint[]).map((cp) => ({
    title: `${cp}: ${rel[cp].n} obs, ${rel[cp].nWeekends} weekends`,
    xLabel: "predicted probability",
    yLabel: "observed frequency",
    series: [
      { name: "perfect", color: COLORS.grey, dash: "4 3", points: [[0, 0], [1, 1]] },
      { name: "observed", color: COLORS.shadow, points: rel[cp].levels.map((l) => [l.predicted, l.observed ?? NaN] as [number, number]) },
      { name: "90% band", color: COLORS.band, dash: "2 2", points: rel[cp].levels.map((l) => [l.predicted, l.interval90[0] ?? NaN] as [number, number]) },
      { name: "", color: COLORS.band, dash: "2 2", points: rel[cp].levels.map((l) => [l.predicted, l.interval90[1] ?? NaN] as [number, number]) },
    ],
    xDomain: [0, 1],
    yDomain: [0, 1],
  }));
  writeChart(
    "calibration-reliability.svg",
    chart({ title: "Reliability: do 10% events happen one time in ten?", subtitle: "Leave-one-weekend-out, weekend-block bootstrap band", panels: relPanels, script: SCRIPT, coingecko: true }),
  );
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
