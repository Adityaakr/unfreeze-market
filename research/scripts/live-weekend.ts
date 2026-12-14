// Live weekend report, Fri 11 Dec 2026 16:00 ET to Mon 14 Dec 2026 (T1 Sun 20:00 ET, T2 Mon 09:30 ET):
// the recorder's minute shadow prices (perps, tickers and pools) and lending oracle prices, the
// token-only proxy from CoinGecko pool candles for the hours before the recorder started, the
// forecast error at each checkpoint against the reference, and Kamino / Jupiter Lend loans just
// before and after each checkpoint (from research/scripts/snapshot-live.ts samples).
// Run after T2: node --env-file=.env research/scripts/live-weekend.ts
// Output: research/out/live-2026-12-11.json, research/charts/live-2026-12-11.svg
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ASSETS } from "../lib/assets.ts";
import { loadBars } from "../lib/bars.ts";
import { CACHE_DIR, fetchJsonCached, readOut, scriptPath, writeChart, writeOut } from "../lib/common.ts";
import { loadPools, loadPoolSeries, shadowAt } from "../lib/pools.ts";
import { ecdf } from "../lib/stats.ts";
import { chart, COLORS, type Panel, type Series } from "../lib/svg.ts";
import { addDays, HOUR, isoUtc, MINUTE, nyParts, nyToUtc } from "../lib/time.ts";
import { RECORDER } from "./snapshot-live.ts";

const SCRIPT = scriptPath(import.meta.url);
const CLOSE = "2026-12-11";
const OPEN = "2026-12-14";
const tClose = nyToUtc(CLOSE, 16);
const tFreeze = nyToUtc(CLOSE, 20);
const T1 = nyToUtc(addDays(OPEN, -1), 20);
const T2 = nyToUtc(OPEN, 9, 30);
const END = nyToUtc(OPEN, 12);
const NOW = Date.now();
const HORIZONS = [48, 24, 12, 6, 3, 1, 0.25];

interface ShadowRow {
  minute: string;
  price: string;
  band_low: string | null;
  band_high: string | null;
  grade: string;
  sources: number;
  oracle_price: string | null;
  gap_pct: string | null;
}
interface OracleRow {
  minute: string;
  protocol: string;
  market: string;
  account: string;
  symbol: string;
  price: string;
  oracle_updated_at: string | null;
}

async function recorder<T>(path: string): Promise<T> {
  // Cache only fully past windows; anything touching the last 30 minutes is refetched.
  return fetchJsonCached<T>(`${RECORDER}${path}`, { cacheKey: `recorder/${path.replace(/[^a-zA-Z0-9]/g, "_")}`, refresh: true, minIntervalMs: 300 });
}

const pct = (a: number, b: number) => a / b - 1;

interface Calib {
  meta: { sigmaByStock: Record<string, number> };
  checkpoints: Record<"T1" | "T2", { buckets: Array<{ hMin: number; hMax: number; quantiles: number[]; n: number; nWeekends: number }> }>;
}

/** Empirical CDF value of z under the calibration bucket for h hours to go. */
function forecastPercentile(cal: Calib, cp: "T1" | "T2", h: number, z: number) {
  const b = cal.checkpoints[cp].buckets.find((x) => h >= x.hMin && h < x.hMax);
  if (!b || !b.quantiles.length) return null;
  return { percentile: ecdf(b.quantiles, z), bucket: `${b.hMin}-${b.hMax}h`, n: b.n, nWeekends: b.nWeekends };
}

async function assetReport(ticker: string, cal: Calib) {
  const a = ASSETS.find((x) => x.ticker === ticker)!;
  const sigma = cal.meta.sigmaByStock[ticker] ?? null;
  const to = Math.min(NOW, END);
  // A recorder minute with no live source carries price 0: treat it as missing (a dash, never zero).
  const shadow = (await recorder<{ rows: ShadowRow[] }>(`/api/shadow?asset=${ticker}&from=${isoUtc(tClose - HOUR)}&to=${isoUtc(to)}`)).rows.filter((r) => Number(r.price) > 0);
  const oracleRows = (await recorder<{ rows: OracleRow[] }>(`/api/oracle?asset=${ticker}&from=${isoUtc(tClose - HOUR)}&to=${isoUtc(to)}`)).rows;
  const bars = await loadBars(ticker, { refresh: true });
  const cBar = bars.find((b) => b.date === CLOSE);
  const oBar = bars.find((b) => b.date === OPEN);
  const C = cBar?.close ?? null;
  const R2 = oBar && NOW > T2 + 5 * MINUTE ? oBar.open : null;

  // Token-only proxy (hourly pool candles) for the hours before the recorder's first minute.
  const firstRec = shadow[0] ? Date.parse(shadow[0].minute) : to;
  let proxy: Array<[string, number]> = [];
  if (!a.treasuryModel && C != null && firstRec > tClose + HOUR) {
    const pools = await loadPools(a);
    const series = await loadPoolSeries(a, pools, "hour", tClose - 4 * HOUR, firstRec + HOUR);
    const anchor = shadowAt(series, tClose / 1000 - 3600)?.price;
    if (anchor)
      for (let t = tClose; t + HOUR <= firstRec; t += HOUR) {
        const s = shadowAt(series, t / 1000);
        if (s) proxy.push([isoUtc(t + HOUR), (C * s.price) / anchor]);
      }
  }

  // Oracles: per account, the price series, freeze runs and steps after each checkpoint.
  const byAccount = new Map<string, OracleRow[]>();
  for (const r of oracleRows) {
    if (!byAccount.has(r.account)) byAccount.set(r.account, []);
    byAccount.get(r.account)!.push(r);
  }
  const oracles = [...byAccount.entries()].map(([account, rows]) => {
    const steps: Array<{ minute: string; from: number; to: number; pct: number }> = [];
    for (let i = 1; i < rows.length; i++) {
      const p0 = Number(rows[i - 1]!.price);
      const p1 = Number(rows[i]!.price);
      if (p1 !== p0) steps.push({ minute: rows[i]!.minute, from: p0, to: p1, pct: pct(p1, p0) });
    }
    const after = (t: number) => steps.find((s) => Date.parse(s.minute) >= t) ?? null;
    const lastBefore = (t: number) => {
      const r = rows.filter((x) => Date.parse(x.minute) < t).at(-1);
      return r ? Number(r.price) : null; // raw-token price as the lending market holds it
    };
    const frozenSpan = rows.length
      ? (() => {
          // longest unchanged stretch inside the freeze
          let best = { from: rows[0]!.minute, to: rows[0]!.minute, minutes: 0, price: Number(rows[0]!.price) };
          let i = 0;
          while (i < rows.length) {
            let j = i;
            while (j + 1 < rows.length && rows[j + 1]!.price === rows[i]!.price) j++;
            const mins = (Date.parse(rows[j]!.minute) - Date.parse(rows[i]!.minute)) / MINUTE;
            if (mins > best.minutes) best = { from: rows[i]!.minute, to: rows[j]!.minute, minutes: mins, price: Number(rows[i]!.price) };
            i = j + 1;
          }
          return best;
        })()
      : null;
    return {
      protocol: rows[0]!.protocol,
      market: rows[0]!.market,
      account,
      symbol: rows[0]!.symbol,
      rawPriceBeforeT1: lastBefore(T1),
      rawPriceBeforeT2: lastBefore(T2),
      firstStepAfterT1: after(T1),
      firstStepAfterT2: after(T2),
      changesDuringFreeze: steps.filter((s) => Date.parse(s.minute) > tFreeze && Date.parse(s.minute) < T1).length,
      longestUnchanged: frozenSpan,
      lastOracleUpdate: rows.at(-1)?.oracle_updated_at ?? null,
    };
  });

  // Shadow at horizons before each checkpoint (recorder first, proxy before it started).
  const shadowAtMs = (ms: number): { price: number; source: string; grade?: string; oraclePerShare?: number | null } | null => {
    const r = shadow.filter((x) => Date.parse(x.minute) <= ms).at(-1);
    if (r && ms - Date.parse(r.minute) <= 15 * MINUTE)
      return { price: Number(r.price), source: "recorder-v1", grade: r.grade, oraclePerShare: r.oracle_price ? Number(r.oracle_price) : null };
    const p = proxy.filter(([t]) => Date.parse(t) <= ms).at(-1);
    if (p && ms - Date.parse(p[0]) <= 90 * MINUTE) return { price: p[1], source: "token-proxy" };
    return null;
  };
  const oracleAtFreeze = shadow.find((x) => x.oracle_price)?.oracle_price;
  const O = oracleAtFreeze ? Number(oracleAtFreeze) : null; // per share, the price the lending market holds
  const t1Row = shadow.find((x) => Date.parse(x.minute) >= T1 + 30 * MINUTE);
  const R1proxy = NOW > T1 + 30 * MINUTE && t1Row ? Number(t1Row.price) : null;

  const errors = (cp: "T1" | "T2", R: number | null, T: number) =>
    HORIZONS.map((h) => {
      const s = shadowAtMs(T - h * HOUR);
      if (!s || R == null) return { hoursBefore: h, shadow: s?.price ?? null, source: s?.source ?? null, error: null, z: null, forecastPercentile: null };
      const err = Math.log(R / s.price);
      const z = sigma ? err / sigma : null;
      return { hoursBefore: h, shadow: s.price, source: s.source, grade: s.grade ?? null, error: err, z, forecastPercentile: z == null ? null : forecastPercentile(cal, cp, h, z) };
    });

  const min = shadow.length ? shadow.reduce((x, y) => (Number(y.price) < Number(x.price) ? y : x)) : null;
  const max = shadow.length ? shadow.reduce((x, y) => (Number(y.price) > Number(x.price) ? y : x)) : null;
  return {
    ticker,
    wrapper: a.wrapper,
    sigma,
    reference: { fridayClose: C, mondayOpen: R2, gapPct: C && R2 ? pct(R2, C) : null, t1Reference: R1proxy, t1ReferenceNote: "recorder shadow 30 minutes after T1 (overnight session reopened)" },
    frozenOraclePerShare: O,
    frozenErrorAtT2: O && R2 ? Math.log(R2 / O) : null,
    oracles,
    shadowRange: min && max ? { low: Number(min.price), lowAt: min.minute, high: Number(max.price), highAt: max.minute } : null,
    recorderMinutes: shadow.length,
    proxyHours: proxy.length,
    forecastErrorT1: errors("T1", R1proxy, T1),
    forecastErrorT2: errors("T2", R2, T2),
    timelineColumns: ["t", "shadow", "bandLow", "bandHigh", "grade", "sources", "oraclePerShare", "source"],
    timeline: [
      ...proxy.map(([t, p]) => [t, p, null, null, null, null, O, "token-proxy"]),
      ...shadow
        .filter((_, i) => i % 5 === 0)
        .map((r) => [r.minute, Number(r.price), r.band_low ? Number(r.band_low) : null, r.band_high ? Number(r.band_high) : null, r.grade, r.sources, r.oracle_price ? Number(r.oracle_price) : null, "recorder-v1"]),
    ],
  };
}

// ---------------- loans from snapshots ----------------

interface LoanRow {
  protocol: string;
  market: string;
  account: string;
  owner: string;
  collateral: Array<{ asset?: string; symbol?: string; market_value_usd?: string }>;
  debt: Array<{ symbol?: string; market_value_usd?: string }>;
  deposited_value_usd: string | null;
  debt_value_usd: string | null;
  bf_adjusted_debt_usd: string | null;
  liquidation_borrow_usd: string | null;
}
interface Snapshot {
  at: string;
  latest: { rows: Array<{ asset: string; price: string; band_low: string | null; oracle_price: string | null }> };
  loans: Record<string, { minute?: string; rows?: LoanRow[] }>;
}

function loadSnapshots(): Snapshot[] {
  const dir = join(CACHE_DIR, "live");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as Snapshot);
}

function loanHealth(l: LoanRow, ratioByAsset: Map<string, number>) {
  const debt = Number(l.bf_adjusted_debt_usd ?? l.debt_value_usd ?? 0);
  const liq = Number(l.liquidation_borrow_usd ?? 0);
  const dep = Number(l.deposited_value_usd ?? 0);
  if (!(debt > 0) || !(liq > 0) || !(dep > 0)) return null;
  // Each leg's share of the collateral (the per-leg values do not always sum to the deposited value,
  // so only their proportions are used), repriced at shadow / oracle for stock legs.
  const legs = l.collateral.map((c) => ({ v: Number(c.market_value_usd ?? 0), r: c.asset ? (ratioByAsset.get(c.asset) ?? 1) : 1 }));
  const total = legs.reduce((t, x) => t + x.v, 0);
  const factor = total > 0 ? legs.reduce((t, x) => t + (x.v / total) * x.r, 0) : 1;
  return { debt, healthOracle: liq / debt, healthShadow: (liq * factor) / debt };
}

function loansAt(snaps: Snapshot[], target: number, label: string) {
  if (NOW < target) return { label, at: null, note: "not reached yet" };
  const s = snaps.filter((x) => Math.abs(Date.parse(x.at) - target) <= 45 * MINUTE).sort((a, b) => Math.abs(Date.parse(a.at) - target) - Math.abs(Date.parse(b.at) - target))[0];
  if (!s) return { label, at: null, note: "no snapshot within 45 minutes" };
  const ratio = new Map<string, number>();
  const ratioLow = new Map<string, number>();
  for (const r of s.latest.rows) {
    if (r.oracle_price && Number(r.oracle_price) > 0) {
      ratio.set(r.asset, Number(r.price) / Number(r.oracle_price));
      if (r.band_low) ratioLow.set(r.asset, Number(r.band_low) / Number(r.oracle_price));
    }
  }
  const markets = Object.entries(s.loans).map(([market, v]) => {
    const rows = v.rows ?? [];
    const hs = rows.map((l) => ({ l, h: loanHealth(l, ratio), hc: loanHealth(l, ratioLow) })).filter((x) => x.h != null);
    const totalDebt = hs.reduce((t, x) => t + x.h!.debt, 0);
    const atRisk = hs.filter((x) => (x.hc ?? x.h)!.healthShadow < 1);
    const watch = hs.filter((x) => x.h!.healthShadow >= 1 && x.h!.healthShadow < 1.15);
    const ranked = [...hs].sort((a, b) => a.h!.healthShadow - b.h!.healthShadow);
    return {
      market,
      snapshotMinute: v.minute ?? null,
      loans: rows.length,
      loansWithDebt: hs.length,
      totalDebtUsd: totalDebt,
      debtAtRiskUsd: atRisk.reduce((t, x) => t + x.h!.debt, 0),
      watchListDebtUsd: watch.reduce((t, x) => t + x.h!.debt, 0),
      nearest: ranked.slice(0, 5).map((x) => ({
        account: x.l.account,
        debtUsd: x.h!.debt,
        healthAtOracle: x.h!.healthOracle,
        healthAtShadow: x.h!.healthShadow,
        healthConservative: x.hc?.healthShadow ?? null,
        collateral: x.l.collateral.map((c) => c.symbol ?? c.asset).join("+"),
      })),
    };
  });
  return { label, at: s.at, markets };
}

/** Loans whose debt fell or that vanished between snapshots around a checkpoint (liquidation candidates). */
function debtDrops(snaps: Snapshot[], T: number) {
  if (NOW < T + 2 * HOUR) return { window: [isoUtc(T - 2 * HOUR), isoUtc(T + 2 * HOUR)], note: "not reached yet" };
  const before = snaps.filter((x) => Date.parse(x.at) <= T - 2 * HOUR + 15 * MINUTE).at(-1);
  const after = snaps.find((x) => Date.parse(x.at) >= T + 2 * HOUR - 15 * MINUTE);
  if (!before || !after) return { window: [isoUtc(T - 2 * HOUR), isoUtc(T + 2 * HOUR)], note: "snapshots missing" };
  const out: Array<{ market: string; account: string; debtBefore: number; debtAfter: number | null; collateralBefore: number; collateralAfter: number | null }> = [];
  for (const [market, v] of Object.entries(before.loans)) {
    const afterRows = new Map((after.loans[market]?.rows ?? []).map((l) => [l.account, l]));
    for (const l of v.rows ?? []) {
      const d0 = Number(l.debt_value_usd ?? 0);
      if (d0 < 100) continue;
      const l1 = afterRows.get(l.account);
      const d1 = l1 ? Number(l1.debt_value_usd ?? 0) : null;
      const c0 = Number(l.deposited_value_usd ?? 0);
      const c1 = l1 ? Number(l1.deposited_value_usd ?? 0) : null;
      // a liquidation repays debt and removes collateral in the same step
      if ((d1 == null || d1 < d0 * 0.95) && (c1 == null || c1 < c0 * 0.97)) out.push({ market, account: l.account, debtBefore: d0, debtAfter: d1, collateralBefore: c0, collateralAfter: c1 });
    }
  }
  return { window: [isoUtc(T - 2 * HOUR), isoUtc(T + 2 * HOUR)], snapshots: [before.at, after.at], candidates: out, note: "Candidates repaid debt and lost collateral in the window: a liquidation or a voluntary deleverage. Confirm by transaction." };
}

async function main() {
  const cal = readOut<Calib>("calibration.json");
  const tickers = ASSETS.map((a) => a.ticker);
  const assets = [];
  for (const t of tickers) {
    try {
      assets.push(await assetReport(t, cal));
      console.log(`${t} done`);
    } catch (err) {
      console.warn(`${t}: ${(err as Error).message}`);
    }
  }
  const snaps = loadSnapshots();
  const loans = {
    beforeT1: loansAt(snaps, T1 - 30 * MINUTE, "30 minutes before T1"),
    afterT1: loansAt(snaps, T1 + 2 * HOUR, "2 hours after T1"),
    beforeT2: loansAt(snaps, T2 - 30 * MINUTE, "30 minutes before T2"),
    afterT2: loansAt(snaps, T2 + 2 * HOUR, "2 hours after T2"),
    latest: snaps.length ? loansAt(snaps, Date.parse(snaps.at(-1)!.at), "latest snapshot") : null,
    debtDropsNearT1: debtDrops(snaps, T1),
    debtDropsNearT2: debtDrops(snaps, T2),
    snapshots: snaps.length,
  };
  const status = NOW < T1 ? "before T1" : NOW < T2 ? "between T1 and T2" : NOW < T2 + 2 * HOUR ? "within two hours after T2" : "complete";
  writeOut("live-2026-12-11.json", {
    meta: {
      script: SCRIPT,
      generatedAt: new Date(NOW).toISOString(),
      status,
      times: { fridayClose: isoUtc(tClose), freeze: isoUtc(tFreeze), T1: isoUtc(T1), T2: isoUtc(T2) },
      sources: {
        recorder: `${RECORDER} (/api/shadow, /api/oracle; shadow method recorder-v1 with perps, tickers and pools)`,
        proxy: "CoinGecko Solana pool hourly candles, token-only, for hours before the recorder's first minute (2026-12-12 21:06 UTC)",
        reference: "daily bars (docs/research.md): Friday close and Monday open",
        loans: "recorder /api/loans sampled every 10 minutes by research/scripts/snapshot-live.ts",
      },
      method: [
        "Forecast error at a checkpoint: ln(R / S) for the shadow S taken h hours before, and z = error / sigma (sigma from gaps.json).",
        "forecastPercentile places z in the calibration distribution of its bucket (calibration.json): a well-calibrated forecast lands between 5% and 95% nine times in ten.",
        "T2 reference: the official Monday open. T1 reference: the recorder shadow 30 minutes after T1 (overnight session reopened); a proxy, see calibration.json.",
        "Loans: health = liquidation borrow limit / borrow-factor-adjusted debt (Kamino's own numbers at its last refresh); health at shadow scales each loan's limit by its collateral repriced at shadow/oracle per asset; conservative uses the band low. Debt at risk: conservative health below 1. Watch list: health at shadow 1 to 1.15.",
        "Missing values are null and show as a dash, never as zero.",
      ],
    },
    assets,
    loans,
  });
  chartLive(assets.filter((a) => ["NVDA", "TSLA", "SPY", "QQQ"].includes(a.ticker)));
}

function chartLive(assets: Awaited<ReturnType<typeof assetReport>>[]) {
  const panels: Panel[] = assets.map((a) => {
    const t0 = tClose;
    const hx = (iso: string) => (Date.parse(iso) - t0) / HOUR;
    const rows = a.timeline as Array<[string, number | null, number | null, number | null, string | null, number | null, number | null, string]>;
    const series: Series[] = [
      { name: "shadow", color: COLORS.shadow, points: rows.map((r) => [hx(r[0]), r[1] ?? NaN]) },
      { name: "oracle (per share)", color: COLORS.oracle, points: rows.map((r) => [hx(r[0]), r[6] ?? NaN]), width: 2 },
    ];
    const ticks: number[] = [];
    for (let x = 0; x <= (END - t0) / HOUR; x += 12) ticks.push(x);
    return {
      title: `${a.ticker}: oracle vs shadow`,
      series,
      vlines: [
        { x: (T1 - t0) / HOUR, color: "#6b7685", label: "T1" },
        { x: (T2 - t0) / HOUR, color: COLORS.ref, label: "T2" },
      ],
      hlines: a.reference.mondayOpen ? [{ y: a.reference.mondayOpen, color: COLORS.ref, label: "Mon open" }] : [],
      xDomain: [0, (END - t0) / HOUR],
      xTicks: ticks,
      xFormat: (x) => {
        const p = nyParts(t0 + x * HOUR);
        return `${p.weekday} ${String(p.hour).padStart(2, "0")}h`;
      },
    };
  });
  writeChart("live-2026-12-11.svg", chart({ title: "Live weekend, 11-14 Dec 2026", subtitle: "Recorder shadow price (perps, tickers, pools) against the lending oracle, New York time", panels, script: SCRIPT, coingecko: true }));
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
