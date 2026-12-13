// Replays of three November 2026 Nvidia events on Solana: NVDAx pool prices (CoinGecko onchain
// minute candles and trades), the price Kamino's NVDAx reserves actually used (Kamino reserve
// history), daily bars, and NVDAx-backed Kamino loans (research/out/kamino-nvdax-loans.json, made by
// research/scripts/kamino-loans.ts) when that file exists.
// Run: node --env-file=.env research/scripts/replay.ts
// Output: research/out/replay-<id>.json, research/out/replays.json, research/charts/replay-<id>.svg
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { asset } from "../lib/assets.ts";
import { loadBars } from "../lib/bars.ts";
import { cg, OUT_DIR, scriptPath, writeChart, writeOut } from "../lib/common.ts";
import { frozenRun, KAMINO_MARKETS, reserveHistory, type ReservePoint } from "../lib/kamino.ts";
import { loadPools, loadPoolSeries, type PoolSeries } from "../lib/pools.ts";
import { weightedQuantile } from "../lib/stats.ts";
import { chart, COLORS, type Panel, type Series } from "../lib/svg.ts";
import { addDays, HOUR, isoUtc, MINUTE, nyParts, nyToUtc } from "../lib/time.ts";

const SCRIPT = scriptPath(import.meta.url);
const NVDA = asset("NVDA");
/** A pool quote older than this is stale (spec: no trade for 30 minutes on a pool). */
const POOL_STALE_MS = 30 * MINUTE;

interface EventDef {
  id: string;
  title: string;
  question: string;
  close: string; // Friday
  open: string; // reopening day
  source: string;
  /** Event key in research/out/kamino-nvdax-loans.json. */
  loansKey: string;
  /** Optional zoom window (ET) for a short move. */
  zoom?: { date: string; from: [number, number]; to: [number, number] };
}

const EVENTS: EventDef[] = [
  {
    id: "2026-11-07-drop",
    title: "Nov 7-8: the Nvidia drop",
    question: "How far below the frozen price did NVDAx-backed loans sit on Sunday, and what happened at the unfreeze?",
    close: "2026-11-06",
    open: "2026-11-09",
    loansKey: "E1",
    source: "The Defiant: Nvidia fell 7.3%; feeds held Friday's price for about 50 hours; tokens had priced 80-88% of the drop at their lows.",
  },
  {
    id: "2026-11-14-rally",
    title: "Nov 14-15: rally then reversal",
    question: "Did the frozen price hide borrowing room, and was any of it drawn?",
    close: "2026-11-13",
    open: "2026-11-16",
    loansKey: "E2",
    source: "The Defiant: lending feeds missed a weekend rally, then stepped up just before it reversed.",
  },
  {
    id: "2026-11-23-preopen",
    title: "Nov 23: the pre-open jump",
    question: "How did loans holding NVDAx fare during the five-minute move?",
    close: "2026-11-20",
    open: "2026-11-23",
    loansKey: "E3",
    source: "Solana Compass: NVDAx moved from about $136 to about $158 in five minutes before the Nasdaq open.",
    zoom: { date: "2026-11-23", from: [7, 0], to: [10, 30] },
  },
];

interface Minute {
  t: number; // ms, end of minute
  shadow: number | null;
  p10: number | null;
  p90: number | null;
  sources: number;
}

/** Per-minute shadow from pool minute closes, each carried forward until it is 30 minutes stale. */
function minuteShadow(series: PoolSeries[], fromMs: number, toMs: number): Minute[] {
  const sorted = series.map((s) => ({ w: s.pool.weight, rows: [...s.close.entries()].sort((a, b) => a[0] - b[0]) }));
  const idx = sorted.map(() => 0);
  const out: Minute[] = [];
  for (let start = fromMs; start < toMs; start += MINUTE) {
    const end = start + MINUTE;
    const vals: number[] = [];
    const ws: number[] = [];
    sorted.forEach((s, k) => {
      while (idx[k]! < s.rows.length && s.rows[idx[k]!]![0] * 1000 < end) idx[k]!++;
      const last = s.rows[idx[k]! - 1];
      if (last && end - (last[0] * 1000 + MINUTE) <= POOL_STALE_MS) {
        vals.push(last[1]);
        ws.push(s.w);
      }
    });
    out.push({
      t: end,
      shadow: vals.length ? weightedQuantile(vals, ws, 0.5) : null,
      p10: vals.length ? weightedQuantile(vals, ws, 0.1) : null,
      p90: vals.length ? weightedQuantile(vals, ws, 0.9) : null,
      sources: vals.length,
    });
  }
  return out;
}

function priceAt(points: ReservePoint[], ms: number): number | null {
  let p: number | null = null;
  for (const x of points) {
    if (Date.parse(x.t) <= ms) p = x.price;
    else break;
  }
  return p;
}

interface TradeRow {
  attributes: { block_timestamp: string; price_from_in_usd: string; price_to_in_usd: string; from_token_address: string; volume_in_usd: string; is_anomalous?: boolean };
}

async function trades(pool: string, fromMs: number, toMs: number): Promise<Array<{ t: number; price: number; usd: number }>> {
  const out: Array<{ t: number; price: number; usd: number }> = [];
  let cursor: string | null = null;
  for (let page = 0; page < 400; page++) {
    const q: string = `/onchain/networks/solana/pools/${pool}/trades/range?from=${Math.floor(fromMs / 1000)}&to=${Math.floor(toMs / 1000)}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const res: { data: TradeRow[]; meta?: { next_cursor?: string | null } } = await cg(q);
    for (const r of res.data ?? []) {
      const a = r.attributes;
      if (a.is_anomalous) continue;
      const sold = a.from_token_address === NVDA.mint;
      out.push({ t: Date.parse(a.block_timestamp), price: Number(sold ? a.price_from_in_usd : a.price_to_in_usd), usd: Number(a.volume_in_usd) });
    }
    cursor = res.meta?.next_cursor ?? null;
    if (!cursor || !(res.data ?? []).length) break;
  }
  return out.sort((a, b) => a.t - b.t);
}

const pct = (a: number, b: number) => a / b - 1;

async function replay(ev: EventDef, loansFile: LoansFile | null) {
  const bars = await loadBars("NVDA");
  const cBar = bars.find((b) => b.date === ev.close)!;
  const oBar = bars.find((b) => b.date === ev.open)!;
  const C = cBar.close;
  const R = oBar.open;
  const tClose = nyToUtc(ev.close, 16);
  const tFreeze = nyToUtc(ev.close, 20);
  const T1 = nyToUtc(addDays(ev.open, -1), 20);
  const T2 = nyToUtc(ev.open, 9, 30);
  const fromMs = nyToUtc(ev.close, 12);
  const toMs = nyToUtc(ev.open, 12);

  const pools = (await loadPools(NVDA)).filter((p) => Date.parse(p.createdAt) < fromMs);
  const series = await loadPoolSeries(NVDA, pools, "minute", fromMs - 2 * HOUR, toMs);
  const minutes = minuteShadow(series, fromMs, toMs);

  // Oracle price in use, both Kamino markets with an NVDAx reserve.
  const startIso = new Date(fromMs - 6 * HOUR).toISOString().replace(/:\d\d\.\d\d\dZ$/, ":00.000Z");
  const endIso = new Date(toMs + 6 * HOUR).toISOString().replace(/:\d\d\.\d\d\dZ$/, ":00.000Z");
  const oracle: Record<string, ReservePoint[]> = {};
  const freeze: Record<string, unknown> = {};
  for (const [key, m] of Object.entries(KAMINO_MARKETS)) {
    try {
      const pts = await reserveHistory(m.market, m.nvdaxReserve, startIso, endIso);
      if (!pts.length) continue;
      oracle[key] = pts;
      const run = frozenRun(pts.filter((p) => Date.parse(p.t) >= fromMs && Date.parse(p.t) <= toMs));
      const after = run ? pts.find((p) => Date.parse(p.t) > Date.parse(run.to)) : undefined;
      freeze[key] = run && {
        market: m.name,
        frozenPrice: run.price,
        firstHourAtPrice: run.from,
        lastHourAtPrice: run.to,
        hoursHeld: run.hours,
        unfreezeHour: after?.t ?? null,
        unfreezePrice: after?.price ?? null,
        stepPct: after ? pct(after.price, run.price) : null,
        nvdaxBorrowedDuringFreeze: {
          startTokens: pts.find((p) => p.t === run.from)?.totalBorrows ?? null,
          maxTokens: Math.max(...pts.filter((p) => p.t >= run.from && p.t <= run.to).map((p) => p.totalBorrows)),
          endTokens: pts.find((p) => p.t === run.to)?.totalBorrows ?? null,
          afterUnfreezeTokens: after?.totalBorrows ?? null,
        },
        nvdaxDepositsUsdAtFreeze: pts.find((p) => p.t === run.from)?.depositTvl ?? null,
        liquidationThreshold: pts[0]?.liquidationThreshold ?? null,
        liquidationBonus: [pts[0]?.minLiquidationBonus ?? null, pts[0]?.maxLiquidationBonus ?? null],
      };
    } catch (err) {
      console.warn(`reserve history ${key}: ${(err as Error).message}`);
    }
  }
  const main = oracle.xstocks ?? Object.values(oracle)[0] ?? [];
  const O = priceAt(main, tFreeze) ?? priceAt(main, tClose);

  const inFreeze = minutes.filter((m) => m.t > tClose && m.t <= T2 && m.shadow != null);
  const weekend = minutes.filter((m) => m.t > tFreeze && m.t <= T1 && m.shadow != null);
  const lowM = inFreeze.reduce((a, b) => (b.shadow! < a.shadow! ? b : a), inFreeze[0]!);
  const highM = inFreeze.reduce((a, b) => (b.shadow! > a.shadow! ? b : a), inFreeze[0]!);
  const at = (ms: number) => minutes.filter((m) => m.t <= ms && m.shadow != null).at(-1) ?? null;
  const sunday = at(T1);
  const preOpen = at(T2);

  // Per-pool lows over the freeze (minute lows), for the published-figure reproduction.
  const poolLows = series.map((s) => {
    let lo = Infinity;
    let loT = 0;
    for (const [ts, v] of s.low) if (ts * 1000 >= tClose && ts * 1000 < T2 && v < lo) ((lo = v), (loT = ts * 1000));
    return { pool: s.pool.address, name: s.pool.name, dex: s.pool.dex, reserveUsd: s.pool.reserveUsd, low: Number.isFinite(lo) ? lo : null, at: loT ? isoUtc(loT) : null };
  });
  const drop = pct(R, C);
  const shareOfMove = (p: number) => pct(p, C) / drop;

  // Lows by session window, and when the token market first priced given shares of the Monday move.
  const tPre = nyToUtc(ev.open, 4);
  const windows: Array<[string, number, number]> = [
    ["weekend (Fri 16:00 - Sun 20:00 ET)", tClose, T1],
    ["overnight session (Sun 20:00 - Mon 04:00 ET)", T1, tPre],
    ["pre-market (Mon 04:00 - 09:30 ET)", tPre, T2],
  ];
  const byWindow = windows.map(([name, a, b]) => {
    const ms = minutes.filter((m) => m.t > a && m.t <= b && m.shadow != null);
    if (!ms.length) return { window: name, shadowLow: null, shadowHigh: null };
    const lo = ms.reduce((x, y) => (y.shadow! < x.shadow! ? y : x));
    const hi = ms.reduce((x, y) => (y.shadow! > x.shadow! ? y : x));
    let deepest = Infinity;
    let deepestPool = "";
    for (const s of series) for (const [ts, v] of s.low) if (ts * 1000 >= a && ts * 1000 < b && v < deepest) ((deepest = v), (deepestPool = s.pool.name + " " + s.pool.dex));
    return {
      window: name,
      shadowLow: { t: isoUtc(lo.t), price: lo.shadow, vsClosePct: pct(lo.shadow!, C), shareOfMondayMove: shareOfMove(lo.shadow!) },
      shadowHigh: { t: isoUtc(hi.t), price: hi.shadow, vsClosePct: pct(hi.shadow!, C), shareOfMondayMove: shareOfMove(hi.shadow!) },
      deepestPoolMinuteLow: Number.isFinite(deepest) ? { pool: deepestPool, price: deepest, shareOfMondayMove: shareOfMove(deepest) } : null,
    };
  });
  const crossings = [0.25, 0.5, 0.8, 0.88, 1].map((share) => {
    const target = C * (1 + drop * share);
    const hit = minutes.find((m) => m.t > tClose && m.t <= T2 && m.shadow != null && (drop < 0 ? m.shadow <= target : m.shadow >= target));
    return { share, price: target, firstAt: hit ? isoUtc(hit.t) : null, hoursBeforeT2: hit ? (T2 - hit.t) / HOUR : null };
  });

  const result: Record<string, unknown> = {
    id: ev.id,
    title: ev.title,
    question: ev.question,
    publishedClaim: ev.source,
    times: { fridayClose: isoUtc(tClose), freeze: isoUtc(tFreeze), T1: isoUtc(T1), T2: isoUtc(T2) },
    reference: {
      fridayClose: C,
      mondayOpen: R,
      gapPct: drop,
      mondayHigh: oBar.high,
      mondayLow: oBar.low,
      mondayClose: oBar.close,
    },
    oracle: { frozenPriceXstocks: O, freezeByMarket: freeze },
    shadow: {
      sources: pools.map((p) => ({ pool: p.address, name: p.name, dex: p.dex, reserveUsd: p.reserveUsd, weight: p.weight })),
      atT1: sunday && { t: isoUtc(sunday.t), price: sunday.shadow, vsOraclePct: O ? pct(sunday.shadow!, O) : null, vsClosePct: pct(sunday.shadow!, C) },
      atT2: preOpen && { t: isoUtc(preOpen.t), price: preOpen.shadow, vsOraclePct: O ? pct(preOpen.shadow!, O) : null, errorVsOpenPct: pct(R, preOpen.shadow!) },
      freezeLow: lowM && { t: isoUtc(lowM.t), price: lowM.shadow, vsClosePct: pct(lowM.shadow!, C), vsOraclePct: O ? pct(lowM.shadow!, O) : null, shareOfMondayMove: shareOfMove(lowM.shadow!) },
      freezeHigh: highM && { t: isoUtc(highM.t), price: highM.shadow, vsClosePct: pct(highM.shadow!, C), vsOraclePct: O ? pct(highM.shadow!, O) : null, shareOfMondayMove: shareOfMove(highM.shadow!) },
      weekendRange: weekend.length ? { low: Math.min(...weekend.map((m) => m.shadow!)), high: Math.max(...weekend.map((m) => m.shadow!)) } : null,
      frozenErrorVsOpenPct: O ? pct(R, O) : null,
    },
    byWindow,
    firstPriced: crossings,
    poolLows: poolLows.map((p) => ({ ...p, vsClosePct: p.low ? pct(p.low, C) : null, shareOfMondayMove: p.low ? shareOfMove(p.low) : null })),
  };

  if (ev.zoom) {
    const zFrom = nyToUtc(ev.zoom.date, ...ev.zoom.from);
    const zTo = nyToUtc(ev.zoom.date, ...ev.zoom.to);
    const zm = minutes.filter((m) => m.t > zFrom && m.t <= zTo && m.shadow != null);
    let best = { from: 0, to: 0, rise: -Infinity, p0: 0, p1: 0 };
    for (let i = 0; i < zm.length; i++) {
      for (let j = i + 1; j < zm.length && zm[j]!.t - zm[i]!.t <= 5 * MINUTE; j++) {
        const r = pct(zm[j]!.shadow!, zm[i]!.shadow!);
        if (r > best.rise) best = { from: zm[i]!.t, to: zm[j]!.t, rise: r, p0: zm[i]!.shadow!, p1: zm[j]!.shadow! };
      }
    }
    const tr = await trades(pools[0]!.address, best.from - MINUTE, best.to);
    const inMove = tr.filter((x) => x.t >= best.from - MINUTE && x.t <= best.to);
    result.fiveMinuteMove = {
      window: [isoUtc(best.from), isoUtc(best.to)],
      fromPrice: best.p0,
      toPrice: best.p1,
      risePct: best.rise,
      deepestPool: { pool: pools[0]!.address, name: pools[0]!.name, tradesFetched: tr.length, tradesInMove: inMove.length, volumeUsdInMove: inMove.reduce((s, x) => s + x.usd, 0), minPrice: Math.min(...inMove.map((x) => x.price)), maxPrice: Math.max(...inMove.map((x) => x.price)) },
      oracleDuringMove: Object.fromEntries(Object.entries(oracle).map(([k, pts]) => [k, { atStart: priceAt(pts, best.from), atEnd: priceAt(pts, best.to) }])),
    };
  }

  // NVDAx-backed loans, from the Kamino loan dataset.
  if (loansFile) result.loans = loansReplay(loansFile, ev, { C, R, O, minutes, tClose, T1, T2, oracle: main });

  // Timeline for the Replay screen: 5-minute points plus hourly oracle.
  const timeline = minutes
    .filter((m) => (m.t - fromMs) % (5 * MINUTE) === 0)
    .map((m) => [isoUtc(m.t), m.shadow, m.p10, m.p90, m.sources, priceAt(main, m.t)]);
  result.timelineColumns = ["t", "shadow", "bandLow", "bandHigh", "sources", "oracleXstocks"];
  result.timeline = timeline;
  result.oracleHourly = Object.fromEntries(Object.entries(oracle).map(([k, pts]) => [k, pts.map((p) => [p.t, p.price, p.totalBorrows, p.depositTvl])]));
  result.oracleHourlyColumns = ["t", "price", "nvdaxBorrowedTokens", "nvdaxDepositsUsd"];

  chartFor(ev, minutes, main, { C, R, tClose, T1, T2 });
  return result;
}

// ---------------- loans ----------------

type LoanRow = [string, number | null, number | null, number | null, number | null, number | null, number | null, number | null, number | null];
interface LoanWindowStat {
  obligation: string;
  market: string;
  event: string;
  maxLtvOverLiq?: number;
  maxAt?: string;
  borrowsUsdAtMax?: number;
  ltvBeforeFreeze?: number | null;
  ltvFirstPostOpen?: number | null;
}
interface LoansFile {
  seriesColumns: string[];
  windows: Array<{
    event: string;
    healthSource: string;
    loansWithDebt: number;
    liquidations: number;
    nearestMiss: LoanWindowStat[];
    nearestMissDebtOver1k: LoanWindowStat[];
    loansAboveLiqLtv: number;
    freezeActionSummary: Record<string, number>;
  }>;
  obligations: Array<{ obligation: string; owner?: string; market: string; marketName?: string; hourly?: Record<string, LoanRow[]>; freezeActions?: Array<{ t: string; action: string; token: string; usd: number; event?: string }> }>;
  liquidations: Array<{ signature: string; time: string; obligation: string; market: string; windows: string[]; repaidUsd: number; seizedUsd: number; seized: Array<{ token: string; usd: number }>; repaid: Array<{ token: string; usd: number }> }>;
}

/**
 * Loans holding NVDAx, hour by hour, at the price Kamino used and at the shadow price.
 * Kamino's hourly point is the last snapshot inside the hour, so it is paired with the shadow at the
 * end of that hour. Health = liquidation LTV / LTV. Health at shadow reprices only the NVDAx collateral:
 * deposits' = deposits - n x p_used + n x S, LTV' = borrow-factor-adjusted debt / deposits'.
 */
function loansReplay(
  file: LoansFile,
  ev: EventDef,
  ctx: { C: number; R: number; O: number | null; minutes: Minute[]; tClose: number; T1: number; T2: number; oracle: ReservePoint[] },
) {
  const key = ev.loansKey;
  const win = file.windows.find((w) => w.event === key);
  if (!win) return null;
  const shadowAt = (ms: number) => ctx.minutes.filter((m) => m.t <= ms && m.shadow != null).at(-1)?.shadow ?? null;
  const tFreeze = nyToUtc(ev.close, 20);
  const health = (r: LoanRow, S: number | null) => {
    const [, ltv, liq, dep, , bf, , n, pUsed] = r;
    if (!ltv || !liq || !dep || !bf || !(bf > 0)) return { oracle: null, shadow: null, debt: bf ?? null };
    const hOracle = liq / ltv;
    let hShadow: number | null = null;
    if (S != null && n != null && pUsed != null) {
      const dep2 = dep - n * pUsed + n * S;
      hShadow = dep2 > 0 ? liq / (bf / dep2) : 0;
    }
    return { oracle: hOracle, shadow: hShadow, debt: bf };
  };
  const loans = file.obligations
    .filter((o) => o.hourly?.[key]?.length)
    .map((o) => {
      const rows = o.hourly![key]!;
      const hourly = rows.map((r) => {
        const S = shadowAt(Date.parse(r[0]) + HOUR - MINUTE);
        const h = health(r, S);
        return [r[0], h.oracle, h.shadow, h.debt, r[7], r[8]] as [string, number | null, number | null, number | null, number | null, number | null];
      });
      const at = (ms: number) => hourly.filter((h) => Date.parse(h[0]) + HOUR <= ms + 1).at(-1) ?? null;
      const inFreeze = hourly.filter((h) => Date.parse(h[0]) >= tFreeze - HOUR && Date.parse(h[0]) < ctx.T2 - HOUR);
      const shadowVals = inFreeze.map((h) => h[2]).filter((x): x is number => x != null);
      return {
        obligation: o.obligation,
        owner: o.owner ?? null,
        market: o.marketName ?? o.market,
        debtUsd: Math.max(...hourly.map((h) => h[3] ?? 0)),
        healthAtT1: at(ctx.T1) && { atOracle: at(ctx.T1)![1], atShadow: at(ctx.T1)![2] },
        healthBeforeOpen: at(ctx.T2 - HOUR) && { atOracle: at(ctx.T2 - HOUR)![1], atShadow: at(ctx.T2 - HOUR)![2] },
        healthAfterOpen: at(ctx.T2 + HOUR) && { atOracle: at(ctx.T2 + HOUR)![1] },
        minHealthAtShadowDuringFreeze: shadowVals.length ? Math.min(...shadowVals) : null,
        hourlyColumns: ["t", "healthAtOracle", "healthAtShadow", "debtUsd", "nvdaxAmount", "nvdaxPriceUsed"],
        hourly,
      };
    });
  const withDebt = loans.filter((l) => l.debtUsd >= 1);
  const sumDebt = (xs: typeof loans) => xs.reduce((t, l) => t + l.debtUsd, 0);
  const snapshot = (pick: (l: (typeof loans)[number]) => { atOracle: number | null; atShadow?: number | null } | null) => {
    const xs = withDebt.map((l) => ({ l, h: pick(l) })).filter((x) => x.h != null);
    return {
      loans: xs.length,
      debtUsd: sumDebt(xs.map((x) => x.l)),
      belowOneAtOracle: xs.filter((x) => (x.h!.atOracle ?? 9) < 1).length,
      belowOneAtShadow: xs.filter((x) => x.h!.atShadow != null && x.h!.atShadow < 1).length,
      debtBelowOneAtShadowUsd: sumDebt(xs.filter((x) => x.h!.atShadow != null && x.h!.atShadow < 1).map((x) => x.l)),
      watchAtShadowUsd: sumDebt(xs.filter((x) => x.h!.atShadow != null && x.h!.atShadow >= 1 && x.h!.atShadow < 1.15).map((x) => x.l)),
    };
  };
  const ranked = [...withDebt].filter((l) => l.minHealthAtShadowDuringFreeze != null).sort((a, b) => a.minHealthAtShadowDuringFreeze! - b.minHealthAtShadowDuringFreeze!);
  const big = ranked.filter((l) => l.debtUsd >= 1000);
  const liqs = file.liquidations
    .filter((l) => l.windows.includes(key))
    .map((l) => ({
      signature: l.signature,
      time: l.time,
      obligation: l.obligation,
      market: l.market,
      repaidUsd: l.repaidUsd,
      seizedUsd: l.seizedUsd,
      seized: l.seized.map((x) => x.token).join("+"),
      duringFreeze: Date.parse(l.time) > ctx.tClose && Date.parse(l.time) < ctx.T2,
      nvdaxSeized: l.seized.some((x) => x.token === "NVDAx"),
    }));
  const draws = file.obligations.flatMap((o) => (o.freezeActions ?? []).filter((a) => (a.event ?? key) === key && (a.action === "borrow" || a.action === "withdraw")).map((a) => ({ obligation: o.obligation, ...a })));
  return {
    source: win.healthSource,
    loansWithDebt: win.loansWithDebt,
    loansWithHourlyRows: loans.length,
    atT1: snapshot((l) => l.healthAtT1),
    beforeOpen: snapshot((l) => l.healthBeforeOpen),
    liquidations: liqs,
    liquidationsDuringFreeze: liqs.filter((l) => l.duringFreeze),
    liquidationsSeizingNvdax: liqs.filter((l) => l.nvdaxSeized).length,
    freezeActionSummary: win.freezeActionSummary,
    largestFreezeDraws: draws.sort((a, b) => b.usd - a.usd).slice(0, 10),
    nearestMissKamino: win.nearestMissDebtOver1k.slice(0, 3),
    nearestAtShadow: big.slice(0, 5).map((l) => ({ obligation: l.obligation, market: l.market, debtUsd: l.debtUsd, minHealthAtShadowDuringFreeze: l.minHealthAtShadowDuringFreeze, healthAtT1: l.healthAtT1, healthBeforeOpen: l.healthBeforeOpen, healthAfterOpen: l.healthAfterOpen })),
    obligations: ranked.filter((l) => l.debtUsd >= 1000).slice(0, 25),
    note: "Health = liquidation LTV / LTV from Kamino obligation snapshots (E1 hourly rebuilt from daily snapshots + transactions + hourly oracle: research/out/kamino-nvdax-loans.json). Health at shadow reprices only the NVDAx collateral at the token-market shadow price. Loans under $1k of debt are counted but not listed.",
  };
}

// ---------------- chart ----------------

function chartFor(ev: EventDef, minutes: Minute[], oracle: ReservePoint[], k: { C: number; R: number; tClose: number; T1: number; T2: number }) {
  const t0 = minutes[0]!.t;
  const hx = (ms: number) => (ms - t0) / HOUR;
  const pts = (f: (m: Minute) => number | null): Array<[number, number]> => minutes.filter((_, i) => i % 5 === 0).map((m) => [hx(m.t), f(m) ?? NaN]);
  const oracleSteps: Array<[number, number]> = [];
  for (const p of oracle) {
    const x = hx(Date.parse(p.t));
    if (x < 0 || x > hx(minutes.at(-1)!.t)) continue;
    if (oracleSteps.length) oracleSteps.push([x, oracleSteps.at(-1)![1]]);
    oracleSteps.push([x, p.price]);
  }
  const series: Series[] = [
    { name: "band p10-p90", color: COLORS.band, points: pts((m) => m.p10), width: 1 },
    { name: "", color: COLORS.band, points: pts((m) => m.p90), width: 1 },
    { name: "shadow (NVDAx pools)", color: COLORS.shadow, points: pts((m) => m.shadow) },
    { name: "Kamino oracle in use", color: COLORS.oracle, points: oracleSteps, width: 2 },
  ];
  const nyLabel = (x: number) => {
    const p = nyParts(t0 + x * HOUR);
    return `${p.weekday} ${String(p.hour).padStart(2, "0")}h`;
  };
  const ticks: number[] = [];
  for (let x = 0; x <= hx(minutes.at(-1)!.t); x += 12) ticks.push(x);
  const panels: Panel[] = [
    {
      title: `NVDA per share, USD (ET clock)`,
      xLabel: "New York time",
      series,
      hlines: [
        { y: k.C, color: "#6b7685", label: `Fri close ${k.C.toFixed(2)}` },
        { y: k.R, color: COLORS.ref, label: `Mon open ${k.R.toFixed(2)}` },
      ],
      vlines: [
        { x: hx(k.T1), color: "#6b7685", label: "T1" },
        { x: hx(k.T2), color: COLORS.ref, label: "T2" },
      ],
      xTicks: ticks,
      xFormat: nyLabel,
    },
  ];
  if (ev.zoom) {
    const zFrom = nyToUtc(ev.zoom.date, ...ev.zoom.from);
    const zTo = nyToUtc(ev.zoom.date, ...ev.zoom.to);
    const zm = minutes.filter((m) => m.t > zFrom && m.t <= zTo);
    const zt: number[] = [];
    for (let x = Math.ceil(hx(zFrom)); x <= hx(zTo); x += 1) zt.push(x);
    panels.push({
      title: "Monday pre-open, minute by minute",
      xLabel: "New York time",
      series: [
        { name: "shadow", color: COLORS.shadow, points: zm.map((m) => [hx(m.t), m.shadow ?? NaN]) },
        { name: "Kamino oracle", color: COLORS.oracle, points: oracleSteps.filter(([x]) => x >= hx(zFrom) - 1 && x <= hx(zTo)), width: 2 },
      ],
      vlines: [{ x: hx(k.T2), color: COLORS.ref, label: "09:30" }],
      xDomain: [hx(zFrom), hx(zTo)],
      xTicks: zt,
      xFormat: nyLabel,
    });
  }
  writeChart(
    `replay-${ev.id}.svg`,
    chart({ title: ev.title, subtitle: ev.question, panels, cols: 1, panelW: 900, panelH: 320, script: SCRIPT, coingecko: true }),
  );
}

async function main() {
  const loansPath = join(OUT_DIR, "kamino-nvdax-loans.json");
  const loans = existsSync(loansPath) ? (JSON.parse(readFileSync(loansPath, "utf8")) as LoansFile) : null;
  const index = [];
  for (const ev of EVENTS) {
    const r = await replay(ev, loans);
    writeOut(`replay-${ev.id}.json`, { meta: { script: SCRIPT, generatedAt: new Date().toISOString(), method: METHOD }, ...r });
    index.push({ id: ev.id, title: ev.title, question: ev.question, file: `research/out/replay-${ev.id}.json`, chart: `research/charts/replay-${ev.id}.svg`, reference: r.reference, oracle: r.oracle, shadow: r.shadow });
    console.log(`${ev.id} done`);
  }
  writeOut("replays.json", { meta: { script: SCRIPT, generatedAt: new Date().toISOString(), method: METHOD }, events: index });
}

const METHOD = [
  "Shadow: per-minute reserve-weighted (capped $2M) median of NVDAx Solana pool minute closes (CoinGecko /onchain/networks/solana/pools/{pool}/ohlcv/minute, token=NVDAx mint, USD), pools quoted in USDC/USDT/SOL with at least $25k reserve and created before the window; a pool quote is carried for 30 minutes after its last trade, then stale. Band: weighted 10th-90th percentile across live pools. Token markets only (perps have no history).",
  "CoinGecko USD prices for NVDAx track the per-share price (docs/data-checks.md), so no multiplier is applied.",
  "Oracle: the price Kamino's NVDAx reserves used each hour (assetPriceUSD from api.kamino.finance /kamino-market/{market}/reserves/{reserve}/metrics/history). The freeze is the longest run of an unchanged price in the window.",
  "Reference: Friday close and Monday open from daily bars (docs/research.md).",
  "shareOfMondayMove = (price / Friday close - 1) / (Monday open / Friday close - 1): the part of the Monday gap a price had already priced.",
  "Loans: research/out/kamino-nvdax-loans.json (research/scripts/kamino-loans.ts).",
];

if (import.meta.url === `file://${process.argv[1]}`) await main();
