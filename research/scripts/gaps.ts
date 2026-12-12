// Ten years of weekend gaps (last close before a market closure -> first open after it) for
// every covered stock, with distribution summaries and Student-t fits.
// Run: node research/scripts/gaps.ts      Output: research/out/gaps.json, research/charts/gaps-*.svg
import { ASSETS } from "../lib/assets.ts";
import { BAR_SOURCE, loadBars, type Bar } from "../lib/bars.ts";
import { scriptPath, writeChart, writeOut } from "../lib/common.ts";
import { chart, COLORS, type Panel } from "../lib/svg.ts";
import { fitStudentT, mean, quantileSorted, quantileTable, sorted, std, tLogPdf } from "../lib/stats.ts";
import { daysBetween, weekdayOf } from "../lib/time.ts";

const SCRIPT = scriptPath(import.meta.url);
/** Ten-year window: closures whose last close is on or after this date. */
export const WINDOW_START = "2016-12-01";

export type ClosureKind = "weekend" | "long-weekend" | "midweek-holiday";

export interface Gap {
  /** Last trading date before the closure (usually a Friday). */
  close: string;
  /** First trading date after the closure (usually a Monday). */
  open: string;
  days: number;
  kind: ClosureKind;
  /** ln(first open / (last close - dividend going ex on the reopening day)). */
  logGap: number;
}

const KIND_CODE: Record<ClosureKind, string> = { weekend: "W", "long-weekend": "L", "midweek-holiday": "H" };

export function closures(bars: Bar[]): Gap[] {
  const out: Gap[] = [];
  for (let i = 1; i < bars.length; i++) {
    const a = bars[i - 1] as Bar;
    const b = bars[i] as Bar;
    const days = daysBetween(a.date, b.date);
    if (days <= 1) continue;
    // Does the closure contain a Saturday?
    let hasSaturday = false;
    for (let k = 1; k < days; k++) if ((weekdayOf(a.date) + k) % 7 === 6) hasSaturday = true;
    const kind: ClosureKind = !hasSaturday ? "midweek-holiday" : days === 3 && weekdayOf(a.date) === 5 ? "weekend" : "long-weekend";
    const base = a.close - b.div;
    out.push({ close: a.date, open: b.date, days, kind, logGap: Math.log(b.open / base) });
  }
  return out;
}

function summarize(xs: number[]) {
  const s = sorted(xs);
  const k = Math.max(1, Math.floor(s.length * 0.05));
  const t = fitStudentT(xs);
  return {
    n: xs.length,
    mean: mean(xs),
    sigma: std(xs),
    quantiles: quantileTable(xs),
    /** Mean of the worst 5% of log gaps (the cover pricing stress term). */
    worst5pctMean: mean(s.slice(0, k)),
    best5pctMean: mean(s.slice(-k)),
    tFit: { df: t.df, loc: t.loc, scale: t.scale, n: t.n },
  };
}

async function main() {
  const stocks: Record<string, unknown> = {};
  const pooledZ: number[] = [];
  const panels: Panel[] = [];
  for (const a of ASSETS) {
    const bars = await loadBars(a.ticker);
    const all = closures(bars).filter((g) => g.close >= WINDOW_START);
    const weekend = all.filter((g) => g.kind !== "midweek-holiday");
    const xs = weekend.map((g) => g.logGap);
    const sum = summarize(xs);
    const recent = weekend.filter((g) => g.close >= "2024-12-01").map((g) => g.logGap);
    const ranked = [...weekend].sort((x, y) => x.logGap - y.logGap);
    const pick = (g: Gap) => ({ close: g.close, open: g.open, kind: g.kind, logGap: g.logGap, pct: Math.expm1(g.logGap) });
    for (const x of xs) pooledZ.push(x / sum.sigma);
    stocks[a.ticker] = {
      ticker: a.ticker,
      wrapper: a.wrapper,
      firstClose: weekend[0]?.close ?? null,
      lastOpen: weekend[weekend.length - 1]?.open ?? null,
      lowSample: xs.length < 100,
      ...sum,
      sigmaLast2y: std(recent),
      nLast2y: recent.length,
      nByKind: {
        weekend: all.filter((g) => g.kind === "weekend").length,
        longWeekend: all.filter((g) => g.kind === "long-weekend").length,
        midweekHoliday: all.filter((g) => g.kind === "midweek-holiday").length,
      },
      largestDrops: ranked.slice(0, 3).map(pick),
      largestRises: ranked.slice(-3).reverse().map(pick),
      midweekHolidays: summarize(all.filter((g) => g.kind === "midweek-holiday").map((g) => g.logGap)),
      gapColumns: ["close", "open", "kind", "logGap"],
      gaps: all.map((g) => [g.close, g.open, KIND_CODE[g.kind], g.logGap]),
    };
    if (["NVDA", "TSLA", "SPY", "QQQ"].includes(a.ticker)) panels.push(histPanel(`${a.ticker}: ${xs.length} weekend gaps, σ ${(sum.sigma * 100).toFixed(2)}%`, xs, sum.tFit));
    console.log(`${a.ticker}: n=${xs.length} sigma=${(sum.sigma * 100).toFixed(2)}% p5=${(sum.quantiles.p5! * 100).toFixed(2)}% worst=${(ranked[0]!.logGap * 100).toFixed(1)}% (${ranked[0]!.close})`);
  }
  const pooled = summarize(pooledZ);
  // Out-of-sample check for cover pricing: quantiles from closures before the xStocks launch
  // (2025-06-30), applied to the weekends since. A p-quantile should be breached about p of the time.
  const SPLIT = "2025-06-30";
  const levels = [0.01, 0.05, 0.1, 0.9, 0.95, 0.99];
  const hits = levels.map(() => 0);
  let nTest = 0;
  const perStock: Record<string, unknown> = {};
  for (const a of ASSETS) {
    const st = stocks[a.ticker] as { gaps: Array<[string, string, string, number]> } | undefined;
    if (!st) continue;
    const rows = st.gaps.filter((g) => g[2] !== "H");
    const train = sorted(rows.filter((g) => g[0] < SPLIT).map((g) => g[3]));
    const test = rows.filter((g) => g[0] >= SPLIT).map((g) => g[3]);
    if (train.length < 100 || !test.length) continue;
    const qs = levels.map((l) => quantileSorted(train, l));
    const h = levels.map((_, i) => test.filter((x) => x < (qs[i] as number)).length);
    h.forEach((x, i) => (hits[i]! += x));
    nTest += test.length;
    perStock[a.ticker] = { nTrain: train.length, nTest: test.length, sigmaTrain: std(train), sigmaTest: std(test), breachRate: Object.fromEntries(levels.map((l, i) => [`p${l * 100}`, (h[i] as number) / test.length])) };
  }
  const outOfSample = {
    split: SPLIT,
    note: "Quantiles of each stock's weekend gaps before the split, breached on the weekends after it. Read with the per-stock sigma change: weekend volatility since mid-2025 is higher than the decade before for most names.",
    pooled: { nTest, breachRate: Object.fromEntries(levels.map((l, i) => [`p${l * 100}`, (hits[i] as number) / nTest])) },
    perStock,
  };
  writeOut("gaps.json", {
    meta: {
      script: SCRIPT,
      generatedAt: new Date().toISOString(),
      source: BAR_SOURCE,
      window: { from: WINDOW_START, note: "closures whose last close is on or after this date, through the latest bar" },
      method: [
        "A closure is any pair of consecutive trading days more than one calendar day apart in the daily bars.",
        "kind: weekend = Friday close to Monday open; long-weekend = a closure that spans a Saturday and is longer than 3 days (holiday Friday or Monday); midweek-holiday = a closure without a Saturday.",
        "logGap = ln(open on the reopening day / (last close - cash dividend going ex on the reopening day)). The dividend adjustment matches xStocks, whose Scaled UI multiplier absorbs dividends, so the lending price does not drop on the ex-date.",
        "Summary statistics (sigma, quantiles, tFit, worst5pctMean) use weekend and long-weekend closures only; midweek holidays are summarised separately.",
        "sigma is the sample standard deviation of logGap; the engine standardises errors by it so stocks can be pooled.",
        "tFit is a maximum-likelihood Student-t (EM for loc/scale over a df grid 1.5-60).",
        "worst5pctMean is the mean of the lowest 5% of log gaps (cover pricing stress term).",
      ],
      units: "log returns (ln ratio); pct = exp(logGap) - 1",
      gapRows: "stocks.<T>.gaps rows follow gapColumns; kind W = weekend, L = long-weekend, H = midweek-holiday",
    },
    outOfSample,
    pooledStandardized: { note: "logGap / sigma of its own stock, weekend and long-weekend closures of all stocks", ...pooled },
    stocks,
  });
  writeChart(
    "gaps-histograms.svg",
    chart({
      title: "Friday close to Monday open, ten years",
      subtitle: `Weekend and long-weekend gaps since ${WINDOW_START}, dividend-adjusted; purple = Student-t fit`,
      panels,
      script: SCRIPT,
    }),
  );
}

function histPanel(title: string, xs: number[], t: { df: number; loc: number; scale: number }): Panel {
  const lo = -0.12;
  const hi = 0.12;
  const bw = 0.005;
  const bins = new Map<number, number>();
  for (const x of xs) {
    const k = Math.floor(Math.min(Math.max(x, lo), hi - 1e-9) / bw);
    bins.set(k, (bins.get(k) ?? 0) + 1);
  }
  const n = xs.length;
  const bars = [...bins.entries()].map(([k, c]) => ({ x0: k * bw * 100, x1: (k + 1) * bw * 100, y: c / n / (bw * 100), color: COLORS.grey }));
  const fit: Array<[number, number]> = [];
  for (let x = lo; x <= hi; x += 0.001) fit.push([x * 100, Math.exp(tLogPdf(x, t.df, t.loc, t.scale)) / 100]);
  return {
    title,
    xLabel: "gap, % (clipped at ±12%)",
    yLabel: "density",
    bars,
    series: [{ name: `t fit (df ${t.df})`, color: COLORS.fit, points: fit }],
    vlines: [{ x: 0, color: "#6b7685" }],
    xDomain: [lo * 100, hi * 100],
    xFormat: (x) => `${x}%`,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
