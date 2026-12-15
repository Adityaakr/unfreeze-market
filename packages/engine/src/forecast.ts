/**
 * The called shot: a forecast of the price each lending oracle will print when it reopens after a
 * freeze, frozen at a cut-off and hashed, and its reconciliation against the first print.
 *
 * Pure. The recorder (apps/recorder) and research/scripts/forecast.ts load the same inputs (the
 * recorder's quotes, recorder-v1 shadow, oracle prices and latest loan snapshot at the cut-off) and
 * call buildForecast; the hash is SHA-256 over canonicalJson(file), computed by the caller.
 */
import { addDays, etDateKey, etToUnix, type FreezeWindow } from "./calendar";
import { D, dec, sum, ZERO, type Dec } from "./decimal";
import {
  computeShadowPrice,
  DEFAULT_SHADOW_PARAMS,
  weightedMedian,
  type Quote,
  type ShadowParams,
} from "./shadow";

/** The web Desk's parameters: ticker depth capped at $2M like pools (docs/decisions.md). */
export const FORECAST_SHADOW_PARAMS: ShadowParams = {
  ...DEFAULT_SHADOW_PARAMS,
  tickerDepthCapUsd: "2000000",
};

export const FORECAST_KIND = "unfreeze-forecast";
export const FORECAST_VERSION = 1;

/** Health below this at the forecast is "watch"; below 1 is "liquidatable". */
export const FORECAST_WATCH_HEALTH = "1.15";
/** A forecast more than this far from every oracle of the stock is a unit mismatch, not a call. */
export const FORECAST_MAX_ABS_STEP = "0.25";
/** Loans with less debt than this are counted but not listed. */
export const FORECAST_MIN_LIST_DEBT_USD = "10";

/** Cut-off: 19:15 ET on the day before the reopening trading day, 45 minutes before the earliest reopen (20:00 ET). */
export const FORECAST_CUTOFF_ET_MINUTES = 19 * 60 + 15;
/**
 * The per-loan table is revealed at 21:30 ET on the day before the reopening trading day: 30 minutes
 * after the later of the two possible reopens (the feed's 20:00 ET, the exchanges' 21:00 ET under
 * 23/5), so wallets are never named before a reopen.
 */
export const FORECAST_REVEAL_ET_MINUTES = 21 * 60 + 30;

/**
 * The Monday call (checkpoint T2): Kamino holds its price to the regular open, so its call locks at
 * 09:00 ET on the reopening day, 30 minutes before T2, the pre-open horizon of docs/track-record.md.
 */
export const FORECAST_T2_CUTOFF_ET_MINUTES = 9 * 60;
/** The Monday call is scored on the oracle's reading this long after T2 (10:00 ET), moved or not. */
export const FORECAST_T2_SCORE_AFTER_SEC = 30 * 60;
/** A scoring reading older than this at the scoring time is a recorder gap, not a score. */
export const FORECAST_T2_SCORE_MAX_AGE_SEC = 10 * 60;
/** The Monday call's per-loan table is revealed five minutes after the scoring time. */
export const FORECAST_T2_REVEAL_AFTER_SEC = 35 * 60;

/** T1: the Sunday call, every oracle. T2: the Monday call, Kamino only. */
export type ForecastCheckpoint = "T1" | "T2";

export function forecastCutoffT2(w: FreezeWindow): number {
  return etToUnix(w.nextTradingDay, FORECAST_T2_CUTOFF_ET_MINUTES);
}

export function forecastRevealAtT2(w: FreezeWindow): number {
  return w.t2 + FORECAST_T2_REVEAL_AFTER_SEC;
}

export function forecastCutoff(w: FreezeWindow): number {
  return etToUnix(addDays(w.nextTradingDay, -1), FORECAST_CUTOFF_ET_MINUTES);
}

export function forecastRevealAt(w: FreezeWindow): number {
  return etToUnix(addDays(w.nextTradingDay, -1), FORECAST_REVEAL_ET_MINUTES);
}

export function forecastWindow(w: FreezeWindow): ForecastWindow {
  return {
    lastTradingDay: etDateKey(w.lastTradingDay),
    freezeStart: w.freezeStart,
    t1: w.t1,
    t2: w.t2,
  };
}

// ---------------------------------------------------------------- canonical JSON

/**
 * Canonical JSON: object keys sorted by code point, no whitespace, arrays in order, numbers as
 * JSON.stringify writes them. Money is carried as strings, so no float formatting enters the hash.
 * undefined members are dropped (as JSON.stringify does); non-finite numbers are refused.
 */
export function canonicalJson(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("canonicalJson: non-finite number");
    return JSON.stringify(value);
  }
  if (Array.isArray(value))
    return `[${value.map((v) => (v === undefined ? "null" : canonicalJson(v))).join(",")}]`;
  if (typeof value === "object") {
    const o = value as Record<string, unknown>;
    const keys = Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(",")}}`;
  }
  throw new Error(`canonicalJson: unsupported ${typeof value}`);
}

// ---------------------------------------------------------------- inputs (recorder row shapes)

/** One row of the recorder's `quotes` table (as /api/quotes returns it). */
export interface RecorderQuote {
  source: string;
  venue: string | null;
  instrument: string | null;
  price_usd: string;
  multiplier: string | null;
  weight_usd: string | null;
  observed_at: string | null;
  stale: boolean | null;
  anomaly: boolean | null;
}

/** The recorder's own recorder-v1 shadow at the cut-off (fallback for thin and treasury assets). */
export interface RecorderShadow {
  asset: string;
  minute: string;
  price: string;
  band_low: string | null;
  band_high: string | null;
  grade: "A" | "B" | "C";
  sources: number;
}

/** One lending oracle at the cut-off: price of the raw token and the mint multiplier in force. */
export interface OracleInput {
  asset: string;
  protocol: "kamino" | "jupiter";
  /** Kamino lending market address, or "jupiter-lend". */
  market: string;
  /** Kamino reserve or Jupiter oracle account. */
  account: string;
  symbol: string;
  /** Raw-token price as the oracle stores it. */
  price: string;
  /** Scaled UI multiplier of the mint, "1" when none. */
  multiplier: string;
  /** Recorder minute of the reading. */
  minute: string;
}

export interface LoanLegInput {
  asset?: string;
  symbol: string;
  market_value_usd?: string;
  valueUsd?: string;
}

/** One loan of the recorder's latest snapshot (the /api/loans row shape). */
export interface LoanInput {
  protocol: "kamino" | "jupiter";
  market: string;
  account: string;
  owner: string | null;
  minute: string;
  collateral: LoanLegInput[];
  debt: LoanLegInput[];
  debt_value_usd: string;
  bf_adjusted_debt_usd: string | null;
  liquidation_borrow_usd: string | null;
  extra?: Record<string, unknown> | null;
}

export interface ForecastWindow {
  /** ET date of the last trading day, YYYY-MM-DD. */
  lastTradingDay: string;
  freezeStart: number;
  t1: number;
  t2: number;
}

export interface ForecastInput {
  window: ForecastWindow;
  /** Cut-off, Unix seconds: the minute whose data the forecast uses. */
  cutoff: number;
  /** Quotes per asset at (or just before) the cut-off minute, with that minute. */
  quotes: Record<string, { minute: string | null; rows: RecorderQuote[] }>;
  recorderShadow: Record<string, RecorderShadow | undefined>;
  oracles: OracleInput[];
  loans: LoanInput[];
  /** Display names of markets, by address. */
  marketNames?: Record<string, string>;
  /** Where the inputs came from (recorder URL, snapshot minutes); copied into the file. */
  source: Record<string, string>;
  /** Assets to forecast, in display order. Default: every asset with an oracle. */
  assets?: string[];
  /** T2 keeps only the oracles and loans that reprice at the regular open (Kamino). Default T1. */
  checkpoint?: ForecastCheckpoint;
}

// ---------------------------------------------------------------- shadow from recorder quotes

const toSec = (iso: string | null): number | null =>
  iso ? Math.floor(new Date(iso).getTime() / 1000) : null;

/**
 * Recorder quotes to engine quotes, the Desk's rule (apps/web/src/lib/desk/shadow.ts): perps and
 * tickers per share; a pool is read as raw when price / reference is closer to the mint multiplier
 * than to 1, the reference being the shadow of perps and tickers alone.
 */
export function recorderQuotesToEngine(rows: readonly RecorderQuote[], nowSec: number): Quote[] {
  const market: Quote[] = [];
  for (const r of rows) {
    if (r.source !== "perp" && r.source !== "ticker") continue;
    market.push({
      source: r.source,
      id: `${r.venue}:${r.instrument}`,
      price: r.price_usd,
      basis: "share",
      liquidityUsd: r.weight_usd,
      lastTradeAt: toSec(r.observed_at),
      anomalous: r.anomaly ?? false,
      stale: r.stale ?? false,
    });
  }
  const refShadow = computeShadowPrice({ quotes: market, nowSec, params: FORECAST_SHADOW_PARAMS });
  let ref: number | null = refShadow ? refShadow.price.toNumber() : null;
  if (ref === null) {
    const live = market.filter((q) => !q.stale && !q.anomalous);
    if (live.length)
      ref = weightedMedian(live.map((q) => ({ price: dec(q.price), weight: dec(1) }))).toNumber();
  }
  const pools: Quote[] = [];
  for (const r of rows) {
    if (r.source !== "pool") continue;
    const m = r.multiplier ? Number(r.multiplier) : 1;
    let basis: "share" | "raw" = "share";
    if (ref !== null && m !== 1) {
      const ratio = Number(r.price_usd) / ref;
      if (Math.abs(ratio - m) < Math.abs(ratio - 1)) basis = "raw";
    }
    pools.push({
      source: "pool",
      id: r.instrument ?? r.venue ?? "pool",
      price: r.price_usd,
      basis,
      multiplier: r.multiplier ?? 1,
      liquidityUsd: r.weight_usd,
      lastTradeAt: toSec(r.observed_at),
      anomalous: r.anomaly ?? false,
      stale: r.stale ?? false,
    });
  }
  return [...market, ...pools];
}

export interface ForecastShadow {
  price: string;
  bandLow: string;
  bandHigh: string;
  grade: "A" | "B" | "C";
  sources: number;
  method: "engine" | "recorder-v1";
  /** Recorder minute of the quotes used. */
  minute: string | null;
  /** Weight share by source type, 4 decimals; null for recorder-v1. */
  mix: { perp: string; ticker: string; pool: string; treasury: string } | null;
  /** The five heaviest used quotes: id, source, per-share price, weight. */
  top: Array<{ id: string; source: string; price: string; weightUsd: string }>;
}

const p = (d: Dec, dp: number) => d.toDecimalPlaces(dp, D.ROUND_HALF_EVEN).toFixed(dp);

/**
 * Shadow price at the cut-off, the Desk's rule: engine from quotes; recorder-v1 when the market
 * weight is under the treasury activation level or no quote survives.
 */
export function forecastShadow(
  q: { minute: string | null; rows: RecorderQuote[] } | undefined,
  fallback: RecorderShadow | undefined,
  cutoff: number,
): ForecastShadow | null {
  const rows = q?.rows ?? [];
  const quoteNow = q?.minute ? Math.floor(new Date(q.minute).getTime() / 1000) : cutoff;
  const s = computeShadowPrice({
    quotes: recorderQuotesToEngine(rows, quoteNow),
    nowSec: Math.max(quoteNow, Math.min(cutoff, quoteNow + 120)),
    params: FORECAST_SHADOW_PARAMS,
  });
  const thin = s ? s.totalWeightUsd.lt(dec(FORECAST_SHADOW_PARAMS.treasuryActivationUsd)) : true;
  if (s && !(thin && fallback)) {
    return {
      price: p(s.price, 4),
      bandLow: p(s.bandLow, 4),
      bandHigh: p(s.bandHigh, 4),
      grade: s.grade,
      sources: s.sourceCount,
      method: "engine",
      minute: q?.minute ?? null,
      mix: {
        perp: p(s.sourceMix.perp, 4),
        ticker: p(s.sourceMix.ticker, 4),
        pool: p(s.sourceMix.pool, 4),
        treasury: p(s.sourceMix.treasury, 4),
      },
      top: [...s.used]
        .sort((a, b) => b.weight.cmp(a.weight) || a.id.localeCompare(b.id))
        .slice(0, 5)
        .map((u) => ({
          id: u.id,
          source: u.source,
          price: p(u.price, 4),
          weightUsd: p(u.weight, 0),
        })),
    };
  }
  if (!fallback) return null;
  return {
    price: p(dec(fallback.price), 4),
    bandLow: p(dec(fallback.band_low ?? fallback.price), 4),
    bandHigh: p(dec(fallback.band_high ?? fallback.price), 4),
    grade: fallback.grade,
    sources: fallback.sources,
    method: "recorder-v1",
    minute: fallback.minute,
    mix: null,
    top: [],
  };
}

// ---------------------------------------------------------------- the file

export interface ForecastOracle {
  protocol: "kamino" | "jupiter";
  market: string;
  marketName: string;
  account: string;
  /** Frozen price per share = raw / multiplier. */
  frozen: string;
  raw: string;
  multiplier: string;
  /** Checkpoint at which this protocol's oracle is expected to print: Jupiter T1, Kamino T2. */
  printsAt: "T1" | "T2";
  /** forecast / frozen - 1, 6 decimals. */
  expectedStep: string;
}

export interface ForecastStock {
  asset: string;
  forecast: ForecastShadow;
  oracles: ForecastOracle[];
  /** null when the forecast is a call; otherwise why it gives none (grade C, unit mismatch). */
  noCall: string | null;
}

export interface ForecastLoan {
  protocol: "kamino" | "jupiter";
  market: string;
  marketName: string;
  account: string;
  owner: string | null;
  debtUsd: string;
  healthNow: string;
  /** Health with every stock leg (collateral and debt) at the forecast. */
  healthForecast: string;
  /** Health with collateral at the band low and stock debt at the band high. */
  healthBandLow: string;
  verdict: "liquidatable" | "watch";
  /** Legs at the protocol's own value (USD); asset is null for non-stock legs. */
  collateral: Array<{ asset: string | null; valueUsd: string }>;
  debt: Array<{ asset: string | null; valueUsd: string }>;
  printsAt: "T1" | "T2";
  stocks: string[];
}

export interface ForecastFile {
  kind: typeof FORECAST_KIND;
  version: typeof FORECAST_VERSION;
  /** "T2" on the Monday call; absent on the Sunday call, whose bytes predate the field. */
  checkpoint?: "T2";
  window: { lastTradingDay: string; freezeStart: string; t1: string; t2: string };
  cutoff: string;
  method: Record<string, string>;
  stocks: ForecastStock[];
  loans: ForecastLoan[];
  loanSummary: {
    loansRead: number;
    debtReadUsd: string;
    /** Loans already below health 1 at the frozen price (not credited to the reopen). */
    alreadyBelowOne: number;
    /** Hurt loans under the listing debt floor, counted only. */
    hurtBelowListFloor: number;
    liquidatable: number;
    watch: number;
    debtLiquidatableUsd: string;
    debtWatchUsd: string;
    snapshot: Record<string, string>;
  };
  source: Record<string, string>;
  attribution: string;
  disclaimer: string;
}

const iso = (sec: number) => new Date(sec * 1000).toISOString().replace(".000Z", "Z");

/** "NVDAx" -> "NVDA" when NVDA is a known asset. */
export function legAssetOf(leg: LoanLegInput, known: ReadonlySet<string>): string | null {
  if (leg.asset && known.has(leg.asset)) return leg.asset;
  const s = leg.symbol.toUpperCase();
  if (known.has(s)) return s;
  if (s.endsWith("X") && known.has(s.slice(0, -1))) return s.slice(0, -1);
  return null;
}

const num = (v: string | null | undefined): Dec | null => {
  if (v === null || v === undefined || v === "") return null;
  try {
    const d = dec(v);
    return d.isFinite() ? d : null;
  } catch {
    return null;
  }
};

function legsOf(
  legs: LoanLegInput[],
  known: ReadonlySet<string>,
): Array<{ asset: string | null; valueUsd: string }> {
  return legs
    .map((leg) => ({ asset: legAssetOf(leg, known), v: num(leg.market_value_usd ?? leg.valueUsd) }))
    .filter((x): x is { asset: string | null; v: Dec } => x.v !== null && x.v.gt(0))
    .map((x) => ({ asset: x.asset, valueUsd: p(x.v, 2) }));
}

/** Kamino's oracle reopens at T2 (docs/research.md); Jupiter Lend's at T1. */
export const printsAtOf = (protocol: "kamino" | "jupiter"): "T1" | "T2" =>
  protocol === "kamino" ? "T2" : "T1";

export function buildForecast(input: ForecastInput): ForecastFile {
  const names = input.marketNames ?? {};
  const monday = input.checkpoint === "T2";
  const inScope = (protocol: "kamino" | "jupiter") => !monday || printsAtOf(protocol) === "T2";
  const byAsset = new Map<string, OracleInput[]>();
  for (const o of input.oracles) {
    if (!inScope(o.protocol)) continue;
    const list = byAsset.get(o.asset) ?? [];
    // One reading per market (Jupiter has one oracle account per vault, same price).
    if (!list.some((x) => x.protocol === o.protocol && x.market === o.market)) list.push(o);
    byAsset.set(o.asset, list);
  }
  const assets = input.assets ?? [...byAsset.keys()].sort();
  const stocks: ForecastStock[] = [];
  /** asset -> forecast/oracle ratio per protocol+market, only for assets that make a call. */
  const ratio = new Map<string, Map<string, { mid: Dec; low: Dec; high: Dec }>>();
  for (const asset of assets) {
    const f = forecastShadow(input.quotes[asset], input.recorderShadow[asset], input.cutoff);
    const os = byAsset.get(asset) ?? [];
    if (!f || os.length === 0) continue;
    const oracles: ForecastOracle[] = os
      .map((o) => {
        const m = num(o.multiplier) ?? dec(1);
        const frozen = dec(o.price).div(m.gt(0) ? m : 1);
        return {
          protocol: o.protocol,
          market: o.market,
          marketName: names[o.market] ?? (o.protocol === "jupiter" ? "Jupiter Lend" : o.market),
          account: o.account,
          frozen: p(frozen, 4),
          raw: o.price,
          multiplier: m.toString(),
          printsAt: printsAtOf(o.protocol),
          expectedStep: p(dec(f.price).div(frozen).minus(1), 6),
        };
      })
      .sort(
        (a, b) => a.protocol.localeCompare(b.protocol) || a.marketName.localeCompare(b.marketName),
      );
    const maxStep = dec(FORECAST_MAX_ABS_STEP);
    const noCall =
      f.grade === "C"
        ? "grade C: no call"
        : oracles.every((o) => dec(o.expectedStep).abs().gt(maxStep))
          ? `forecast more than ${maxStep.mul(100).toString()}% from every oracle: unit mismatch suspected, no call`
          : null;
    stocks.push({ asset, forecast: f, oracles, noCall });
    if (!noCall) {
      const m = new Map<string, { mid: Dec; low: Dec; high: Dec }>();
      for (const o of oracles) {
        const fr = dec(o.frozen);
        m.set(`${o.protocol}:${o.market}`, {
          mid: dec(f.price).div(fr),
          low: dec(f.bandLow).div(fr),
          high: dec(f.bandHigh).div(fr),
        });
      }
      ratio.set(asset, m);
    }
  }

  const known = new Set(assets);
  const loans: ForecastLoan[] = [];
  let debtRead = ZERO;
  let read = 0;
  let alreadyBelowOne = 0;
  let dust = 0;
  const snapshot: Record<string, string> = {};
  for (const l of input.loans) {
    if (!inScope(l.protocol)) continue;
    const debt = num(l.bf_adjusted_debt_usd) ?? num(l.debt_value_usd);
    const liq = num(l.liquidation_borrow_usd);
    if (!debt || !debt.gt(0) || !liq || !liq.gt(0)) continue;
    if (!snapshot[l.protocol] || l.minute > snapshot[l.protocol]!) snapshot[l.protocol] = l.minute;
    const marketKey = l.protocol === "jupiter" ? "jupiter:jupiter-lend" : `kamino:${l.market}`;
    const scale = (legs: LoanLegInput[], pick: "mid" | "low" | "high") => {
      let base = ZERO;
      let moved = ZERO;
      let touched = false;
      for (const leg of legs) {
        const v = num(leg.market_value_usd ?? leg.valueUsd);
        if (!v || !v.gt(0)) continue;
        base = base.plus(v);
        const a = legAssetOf(leg, known);
        const r = a ? ratio.get(a)?.get(marketKey) : undefined;
        if (r) touched = true;
        moved = moved.plus(r ? v.mul(r[pick]) : v);
      }
      return { factor: base.gt(0) ? moved.div(base) : dec(1), touched };
    };
    const coll = scale(l.collateral, "mid");
    const collLow = scale(l.collateral, "low");
    const dbt = scale(l.debt, "mid");
    const dbtHigh = scale(l.debt, "high");
    if (!coll.touched && !dbt.touched) continue;
    read += 1;
    debtRead = debtRead.plus(num(l.debt_value_usd) ?? ZERO);
    const hNow = liq.div(debt);
    const hF = hNow.mul(coll.factor).div(dbt.factor);
    const hLow = hNow.mul(collLow.factor).div(dbtHigh.factor);
    const watch = dec(FORECAST_WATCH_HEALTH);
    // Hurt by the reopen: healthy now (at or above 1 at the frozen price), below the watch line
    // at the forecast and worse than now. Loans already below 1 are counted, not credited to it.
    if (hNow.lt(1)) {
      alreadyBelowOne += 1;
      continue;
    }
    if (!(hF.lt(watch) && hF.lt(hNow))) continue;
    if ((num(l.debt_value_usd) ?? debt).lt(dec(FORECAST_MIN_LIST_DEBT_USD))) {
      dust += 1;
      continue;
    }
    const stocksHeld = [
      ...new Set(
        [...l.collateral, ...l.debt]
          .map((x) => legAssetOf(x, known))
          .filter((a): a is string => a !== null),
      ),
    ].sort();
    loans.push({
      protocol: l.protocol,
      market: l.market,
      marketName:
        names[l.market] ??
        (typeof l.extra?.vault === "string"
          ? l.extra.vault
          : l.protocol === "jupiter"
            ? "Jupiter Lend"
            : l.market),
      account: l.account,
      owner: l.owner,
      debtUsd: p(num(l.debt_value_usd) ?? debt, 2),
      healthNow: p(hNow, 4),
      healthForecast: p(hF, 4),
      healthBandLow: p(hLow, 4),
      verdict: hF.lt(1) ? "liquidatable" : "watch",
      printsAt: printsAtOf(l.protocol),
      stocks: stocksHeld,
      collateral: legsOf(l.collateral, known),
      debt: legsOf(l.debt, known),
    });
  }
  loans.sort(
    (a, b) =>
      dec(a.healthForecast).cmp(dec(b.healthForecast)) ||
      dec(b.debtUsd).cmp(dec(a.debtUsd)) ||
      a.account.localeCompare(b.account),
  );
  const liq = loans.filter((x) => x.verdict === "liquidatable");
  const wat = loans.filter((x) => x.verdict === "watch");
  return {
    kind: FORECAST_KIND,
    version: FORECAST_VERSION,
    ...(monday ? { checkpoint: "T2" as const } : {}),
    window: {
      lastTradingDay: input.window.lastTradingDay,
      freezeStart: iso(input.window.freezeStart),
      t1: iso(input.window.t1),
      t2: iso(input.window.t2),
    },
    cutoff: iso(input.cutoff),
    method: {
      forecast: monday
        ? "Expected Kamino oracle price at 10:00 ET = the shadow price at the cut-off (09:00 ET): @unfreeze/engine computeShadowPrice over the recorder's quotes at the cut-off minute (perps, tickers, Solana pools; ticker depth capped at $2M), weighted median with the weighted 10-90% band and grade; recorder-v1 when the market weight is under $250k."
        : "Expected first oracle print at reopen = the shadow price at the cut-off: @unfreeze/engine computeShadowPrice over the recorder's quotes at the cut-off minute (perps, tickers, Solana pools; ticker depth capped at $2M), weighted median with the weighted 10-90% band and grade; recorder-v1 when the market weight is under $250k.",
      oracle:
        "Frozen price per share = the oracle's raw-token price / the mint's Scaled UI multiplier, per lending market, at the cut-off minute. Jupiter Lend prints at T1 (the overnight reopen); Kamino at T2 (the Monday open).",
      health:
        "Health = liquidation borrow limit / borrow-factor-adjusted debt (the protocol's own figures, latest recorder snapshot). Health at forecast scales each stock leg by forecast / frozen price of the loan's own market: H_f = H_now x (sum of collateral legs x ratio / collateral) / (sum of debt legs x ratio / debt). Listed: H_now at least 1, H_f below 1.15 and below H_now, debt at least $10.",
      hash: "SHA-256 of canonicalJson(this file): keys sorted, no whitespace, UTF-8.",
      ...(monday
        ? {
            scoring:
              "Judge: each Kamino reserve's price per share at 10:00 ET, 30 minutes after the regular open: the last recorder reading at or before that minute and at most 10 minutes older, whether or not it has moved. Baseline: the price the same oracle held at the cut-off. Closer = |forecast / judge - 1| < |baseline / judge - 1|, strict. Each stock counts once, on the Kamino xStocks market where it is listed there. Every call made is scored and published, win or lose.",
          }
        : {}),
    },
    stocks,
    loans,
    loanSummary: {
      loansRead: read,
      debtReadUsd: p(debtRead, 2),
      alreadyBelowOne,
      hurtBelowListFloor: dust,
      liquidatable: liq.length,
      watch: wat.length,
      debtLiquidatableUsd: p(sum(liq.map((x) => x.debtUsd)), 2),
      debtWatchUsd: p(sum(wat.map((x) => x.debtUsd)), 2),
      snapshot,
    },
    source: input.source,
    attribution: "Data by CoinGecko API",
    disclaimer:
      "Unfreeze measures risk; this is not financial advice. The forecast, band, grade and health are Unfreeze's computations, not CoinGecko fields.",
  };
}

/** The part published before the reopen: everything but the per-loan rows (the hash covers both). */
export function publicForecast(f: ForecastFile): Omit<ForecastFile, "loans"> & { loans: null } {
  return { ...f, loans: null };
}

// ---------------------------------------------------------------- reconciliation

export interface OraclePrint {
  asset: string;
  protocol: "kamino" | "jupiter";
  market: string;
  /** First per-share price after the reopen that differs from the frozen price. */
  price: string;
  /** When it was first seen (recorder minute or oracle update time), ISO. */
  at: string;
}

export interface ReconRow {
  asset: string;
  protocol: "kamino" | "jupiter";
  market: string;
  marketName: string;
  frozen: string;
  forecast: string;
  bandLow: string;
  bandHigh: string;
  grade: "A" | "B" | "C";
  print: string | null;
  printAt: string | null;
  /** forecast / print - 1. */
  forecastError: string | null;
  /** frozen / print - 1: what the oracle's own frozen price missed by. */
  frozenError: string | null;
  inBand: boolean | null;
  noCall: string | null;
}

export interface ReconSummary {
  rows: ReconRow[];
  printed: number;
  called: number;
  /** Median |forecastError| and |frozenError| over called rows that printed. */
  medianAbsForecastError: string | null;
  medianAbsFrozenError: string | null;
  inBand: number;
  /** Rows where the forecast was closer to the print than the frozen price. */
  forecastCloser: number;
}

const medianAbs = (xs: Dec[]): string | null => {
  if (!xs.length) return null;
  const s = [...xs].map((x) => x.abs()).sort((a, b) => a.cmp(b));
  const m =
    s.length % 2 ? s[(s.length - 1) / 2]! : s[s.length / 2 - 1]!.plus(s[s.length / 2]!).div(2);
  return p(m, 6);
};

export function reconcileForecast(f: ForecastFile, prints: readonly OraclePrint[]): ReconSummary {
  const rows: ReconRow[] = [];
  for (const s of f.stocks) {
    for (const o of s.oracles) {
      const pr = prints.find(
        (x) => x.asset === s.asset && x.protocol === o.protocol && x.market === o.market,
      );
      const print = pr ? dec(pr.price) : null;
      rows.push({
        asset: s.asset,
        protocol: o.protocol,
        market: o.market,
        marketName: o.marketName,
        frozen: o.frozen,
        forecast: s.forecast.price,
        bandLow: s.forecast.bandLow,
        bandHigh: s.forecast.bandHigh,
        grade: s.forecast.grade,
        print: print ? p(print, 4) : null,
        printAt: pr?.at ?? null,
        forecastError: print ? p(dec(s.forecast.price).div(print).minus(1), 6) : null,
        frozenError: print ? p(dec(o.frozen).div(print).minus(1), 6) : null,
        inBand: print
          ? print.gte(dec(s.forecast.bandLow)) && print.lte(dec(s.forecast.bandHigh))
          : null,
        noCall: s.noCall,
      });
    }
  }
  const scored = rows.filter((r) => r.print !== null && r.noCall === null);
  return {
    rows,
    printed: rows.filter((r) => r.print !== null).length,
    called: scored.length,
    medianAbsForecastError: medianAbs(scored.map((r) => dec(r.forecastError!))),
    medianAbsFrozenError: medianAbs(scored.map((r) => dec(r.frozenError!))),
    inBand: scored.filter((r) => r.inBand).length,
    forecastCloser: scored.filter((r) => dec(r.forecastError!).abs().lt(dec(r.frozenError!).abs()))
      .length,
  };
}

export interface LoanOutcome {
  account: string;
  protocol: "kamino" | "jupiter";
  marketName: string;
  debtUsd: string;
  healthNow: string;
  healthForecast: string;
  /** Health with each stock leg at the actual first print; null until the loan's market prints. */
  healthAtPrint: string | null;
  verdict: "liquidatable" | "watch";
  /** Below 1 at the print. */
  belowOneAtPrint: boolean | null;
}

/** Each listed loan restated at the actual first print of its own market. */
export function reconcileLoans(f: ForecastFile, prints: readonly OraclePrint[]): LoanOutcome[] {
  const ratio = new Map<string, Dec>();
  for (const s of f.stocks)
    for (const o of s.oracles) {
      const pr = prints.find(
        (x) => x.asset === s.asset && x.protocol === o.protocol && x.market === o.market,
      );
      if (pr) ratio.set(`${o.protocol}:${o.market}:${s.asset}`, dec(pr.price).div(dec(o.frozen)));
    }
  return f.loans.map((l) => {
    const key = (a: string) =>
      `${l.protocol}:${l.protocol === "jupiter" ? "jupiter-lend" : l.market}:${a}`;
    let missing = false;
    const factor = (legs: Array<{ asset: string | null; valueUsd: string }>) => {
      let base = ZERO;
      let moved = ZERO;
      for (const leg of legs) {
        const v = dec(leg.valueUsd);
        base = base.plus(v);
        if (!leg.asset) {
          moved = moved.plus(v);
          continue;
        }
        const r = ratio.get(key(leg.asset));
        if (!r) missing = true;
        moved = moved.plus(r ? v.mul(r) : v);
      }
      return base.gt(0) ? moved.div(base) : dec(1);
    };
    const c = factor(l.collateral);
    const d = factor(l.debt);
    const h = missing ? null : dec(l.healthNow).mul(c).div(d);
    return {
      account: l.account,
      protocol: l.protocol,
      marketName: l.marketName,
      debtUsd: l.debtUsd,
      healthNow: l.healthNow,
      healthForecast: l.healthForecast,
      healthAtPrint: h ? p(h, 4) : null,
      verdict: l.verdict,
      belowOneAtPrint: h ? h.lt(1) : null,
    };
  });
}

/**
 * First print after a freeze from a minute series of one oracle's per-share price: the first
 * reading at or after `from` whose price differs from `frozen` by more than `tol` (relative).
 */
export function firstPrint(
  series: ReadonlyArray<{ at: string; price: string }>,
  frozen: string,
  fromSec: number,
  tol = "0.00005",
): { at: string; price: string } | null {
  const fr = dec(frozen);
  for (const r of series) {
    if (new Date(r.at).getTime() / 1000 < fromSec) continue;
    if (dec(r.price).div(fr).minus(1).abs().gt(dec(tol))) return r;
  }
  return null;
}

/**
 * The Monday call's judge: the oracle's per-share price at the scoring time (T2 + 30 minutes), the
 * last reading at or before it. No threshold, so a drift before the open is never taken for the
 * reopen and an oracle that did not move scores as unmoved. null on a recorder gap.
 */
export function scoringPrint(
  series: ReadonlyArray<{ at: string; price: string }>,
  t2Sec: number,
): { at: string; price: string } | null {
  const scoreAt = t2Sec + FORECAST_T2_SCORE_AFTER_SEC;
  let last: { at: string; price: string } | null = null;
  for (const r of series) {
    const t = new Date(r.at).getTime() / 1000;
    if (t <= scoreAt && t >= scoreAt - FORECAST_T2_SCORE_MAX_AGE_SEC) last = r;
  }
  return last;
}
