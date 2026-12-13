import { D, dec, sum, minDec, ZERO, type Dec, type DecLike } from "./decimal";
import { toPerShare, type PriceBasis } from "./units";

/** Where a quote comes from. */
export type QuoteSource = "pool" | "ticker" | "perp" | "treasury";

/** One live price for the share, before filtering. */
export interface Quote {
  source: QuoteSource;
  /** Stable id, e.g. pool address, `exchange:wrapper`, perp `exchange:symbol`. */
  id: string;
  price: DecLike;
  /** Unit the price is quoted in; only "raw" is divided by the multiplier. Default "share". */
  basis?: PriceBasis;
  /** Token-2022 multiplier of the wrapper, needed for raw-basis prices. */
  multiplier?: DecLike;
  /** Pool: reserve in USD. Ticker: 2% depth in USD. Perp: open interest in USD. Treasury: ignored. */
  liquidityUsd: DecLike | null;
  /** Last trade time, Unix seconds. */
  lastTradeAt: number | null;
  /** Source-side flags (CoinGecko is_anomaly / is_anomalous, is_stale). */
  anomalous?: boolean;
  stale?: boolean;
}

export interface ShadowParams {
  /** Pool weight cap, USD. */
  poolReserveCapUsd: DecLike;
  /** Perp weight cap, USD. */
  perpOpenInterestCapUsd: DecLike;
  /** Ticker weight cap, USD (none in the spec; set very high). */
  tickerDepthCapUsd: DecLike;
  /** Minimum pool reserve, USD. */
  minPoolReserveUsd: DecLike;
  /** Staleness limits, seconds. */
  perpMaxAgeSec: number;
  poolMaxAgeSec: number;
  tickerMaxAgeSec: number;
  /** The treasury model joins only when market weights sum below this, USD. */
  treasuryActivationUsd: DecLike;
  /** Grade thresholds on band width (fraction of the price). */
  gradeABandMax: DecLike;
  gradeBBandMax: DecLike;
}

export const DEFAULT_SHADOW_PARAMS: ShadowParams = {
  poolReserveCapUsd: "2000000",
  perpOpenInterestCapUsd: "20000000",
  tickerDepthCapUsd: "1000000000000",
  minPoolReserveUsd: "25000",
  perpMaxAgeSec: 10 * 60,
  poolMaxAgeSec: 30 * 60,
  tickerMaxAgeSec: 30 * 60,
  treasuryActivationUsd: "250000",
  gradeABandMax: "0.01",
  gradeBBandMax: "0.03",
};

export type DropReason = "stale" | "anomalous" | "min-reserve" | "no-weight" | "bad-price";

export interface WeightedQuote {
  source: QuoteSource;
  id: string;
  /** Per-share price. */
  price: Dec;
  weight: Dec;
}

export interface DroppedQuote {
  id: string;
  source: QuoteSource;
  reason: DropReason;
}

/** Weight of a quote before filtering: capped liquidity per source type. */
export function quoteWeight(q: Quote, params: ShadowParams = DEFAULT_SHADOW_PARAMS): Dec {
  if (q.liquidityUsd === null || q.liquidityUsd === undefined) return ZERO;
  const l = D.max(dec(q.liquidityUsd), 0);
  switch (q.source) {
    case "pool":
      return minDec(l, params.poolReserveCapUsd);
    case "perp":
      return minDec(l, params.perpOpenInterestCapUsd);
    case "ticker":
      return minDec(l, params.tickerDepthCapUsd);
    case "treasury":
      return l;
  }
}

/** Why a quote is dropped, or null to keep it. */
export function dropReason(
  q: Quote,
  nowSec: number,
  params: ShadowParams = DEFAULT_SHADOW_PARAMS,
): DropReason | null {
  const p = dec(q.price);
  if (!p.isFinite() || p.lte(0)) return "bad-price";
  if (q.anomalous) return "anomalous";
  if (q.source !== "treasury") {
    if (q.stale) return "stale";
    const maxAge =
      q.source === "perp"
        ? params.perpMaxAgeSec
        : q.source === "pool"
          ? params.poolMaxAgeSec
          : params.tickerMaxAgeSec;
    if (q.lastTradeAt === null || nowSec - q.lastTradeAt > maxAge) return "stale";
  }
  if (
    q.source === "pool" &&
    (q.liquidityUsd === null || dec(q.liquidityUsd).lt(dec(params.minPoolReserveUsd)))
  ) {
    return "min-reserve";
  }
  if (quoteWeight(q, params).lte(0)) return "no-weight";
  return null;
}

/**
 * Weighted percentile (step definition). Sort by price, accumulate weight, and return the first price
 * at which the cumulative weight passes p x W. When it lands exactly on p x W the two neighbouring
 * prices are averaged, so two equal weights give their midpoint as the median.
 */
export function weightedPercentile(
  quotes: readonly { price: Dec; weight: Dec }[],
  p: DecLike,
): Dec {
  const qs = quotes.filter((q) => q.weight.gt(0)).sort((a, b) => a.price.cmp(b.price));
  if (qs.length === 0) throw new Error("no weighted quotes");
  const target = sum(qs.map((q) => q.weight)).mul(dec(p));
  let cum = ZERO;
  for (let i = 0; i < qs.length; i++) {
    cum = cum.plus(qs[i]!.weight);
    if (cum.gt(target)) return qs[i]!.price;
    if (cum.eq(target)) {
      const next = qs[i + 1];
      return next ? qs[i]!.price.plus(next.price).div(2) : qs[i]!.price;
    }
  }
  return qs[qs.length - 1]!.price;
}

export const weightedMedian = (quotes: readonly { price: Dec; weight: Dec }[]): Dec =>
  weightedPercentile(quotes, "0.5");

export type Grade = "A" | "B" | "C";

/**
 * A: three or more live sources including a perp and a band under 1%.
 * B: two or more sources with a band of at most 3% (covers "two sources or a band of 1-3%").
 * C: otherwise. A treasury-model price is capped at B.
 */
export function gradeShadow(
  sourceCount: number,
  hasPerp: boolean,
  bandWidth: DecLike,
  usesTreasuryModel: boolean,
  params: ShadowParams = DEFAULT_SHADOW_PARAMS,
): Grade {
  const bw = dec(bandWidth);
  let g: Grade = "C";
  if (sourceCount >= 3 && hasPerp && bw.lt(dec(params.gradeABandMax))) g = "A";
  else if (sourceCount >= 2 && bw.lte(dec(params.gradeBBandMax))) g = "B";
  if (usesTreasuryModel && g === "A") g = "B";
  return g;
}

/** A gap past this between shadow and oracle is implausible unless many sources agree. */
export const IMPLAUSIBLE_GAP = 0.25;
/** Fewer live sources than this cannot carry an implausible gap at grade A or B. */
export const IMPLAUSIBLE_GAP_MIN_SOURCES = 5;

/**
 * Sanity guard on the grade once the oracle is known: a gap above 25% with fewer than five live
 * sources is more likely a bad feed (stale reserve, wrong mapping, units) than a real move, so the
 * shadow drops to grade C and gives no advice on its own.
 */
export function guardGrade(grade: Grade, gap: number | null, sourceCount: number): Grade {
  if (gap === null || !Number.isFinite(gap)) return grade;
  if (Math.abs(gap) > IMPLAUSIBLE_GAP && sourceCount < IMPLAUSIBLE_GAP_MIN_SOURCES) return "C";
  return grade;
}

export interface ShadowPrice {
  /** Weighted median, per share. */
  price: Dec;
  /** Weighted 10th and 90th percentiles. */
  bandLow: Dec;
  bandHigh: Dec;
  /** (bandHigh - bandLow) / price. */
  bandWidth: Dec;
  grade: Grade;
  /** Count of live sources used. */
  sourceCount: number;
  /** Weight share by source type. */
  sourceMix: Record<QuoteSource, Dec>;
  totalWeightUsd: Dec;
  usesTreasuryModel: boolean;
  used: WeightedQuote[];
  dropped: DroppedQuote[];
  /** Newest last-trade time among the used quotes. */
  asOf: number | null;
}

export interface ShadowInput {
  quotes: readonly Quote[];
  nowSec: number;
  /** Treasury-model shadow value per share, if the stock is a treasury company. */
  treasuryValue?: DecLike | null;
  params?: ShadowParams;
}

/**
 * Shadow price of one share: filter, convert to per share, weight, weighted median, 10-90 band, grade.
 * Returns null when no quote survives.
 */
export function computeShadowPrice(input: ShadowInput): ShadowPrice | null {
  const params = input.params ?? DEFAULT_SHADOW_PARAMS;
  const used: WeightedQuote[] = [];
  const dropped: DroppedQuote[] = [];
  let asOf: number | null = null;
  for (const q of input.quotes) {
    if (q.source === "treasury") continue; // the treasury model enters below
    const r = dropReason(q, input.nowSec, params);
    if (r) {
      dropped.push({ id: q.id, source: q.source, reason: r });
      continue;
    }
    used.push({
      source: q.source,
      id: q.id,
      price: toPerShare(q.price, q.basis ?? "share", q.multiplier ?? 1),
      weight: quoteWeight(q, params),
    });
    if (q.lastTradeAt !== null && (asOf === null || q.lastTradeAt > asOf)) asOf = q.lastTradeAt;
  }

  const marketWeight = sum(used.map((u) => u.weight));
  let usesTreasuryModel = false;
  const tv = input.treasuryValue;
  if (
    tv !== undefined &&
    tv !== null &&
    dec(tv).gt(0) &&
    marketWeight.lt(dec(params.treasuryActivationUsd))
  ) {
    // The model fills the weight the market lacks, up to the activation level.
    used.push({
      source: "treasury",
      id: "treasury-model",
      price: dec(tv),
      weight: dec(params.treasuryActivationUsd).minus(marketWeight),
    });
    usesTreasuryModel = true;
  }
  if (used.length === 0) return null;

  const price = weightedMedian(used);
  const bandLow = weightedPercentile(used, "0.1");
  const bandHigh = weightedPercentile(used, "0.9");
  const bandWidth = bandHigh.minus(bandLow).div(price);
  const totalWeightUsd = sum(used.map((u) => u.weight));
  const sourceMix: Record<QuoteSource, Dec> = {
    pool: ZERO,
    ticker: ZERO,
    perp: ZERO,
    treasury: ZERO,
  };
  for (const u of used) sourceMix[u.source] = sourceMix[u.source].plus(u.weight);
  for (const k of Object.keys(sourceMix) as QuoteSource[])
    sourceMix[k] = sourceMix[k].div(totalWeightUsd);
  const hasPerp = used.some((u) => u.source === "perp");
  return {
    price,
    bandLow,
    bandHigh,
    bandWidth,
    grade: gradeShadow(used.length, hasPerp, bandWidth, usesTreasuryModel, params),
    sourceCount: used.length,
    sourceMix,
    totalWeightUsd,
    usesTreasuryModel,
    used,
    dropped,
    asOf,
  };
}

/** Gap of the shadow price against the oracle price, both per share: g = S / O - 1. */
export function gapVsOracle(shadow: DecLike, oracle: DecLike): Dec {
  const o = dec(oracle);
  if (o.lte(0)) throw new Error("oracle price must be positive");
  return dec(shadow).div(o).minus(1);
}

/** One coin held by a treasury company. */
export interface TreasuryHolding {
  coinId: string;
  /** Coins per share (CoinGecko amount_per_share). */
  amountPerShare: DecLike;
  /** Coin price at the freeze (Friday 20:00 ET). */
  priceAtFreeze: DecLike;
  /** Coin price now. */
  priceNow: DecLike;
}

/**
 * Treasury-company shadow value: the frozen share price scaled by the move in the coins held per share,
 *   S = O x sum(a_i C_i,now) / sum(a_i C_i,freeze).
 * Assumes the premium to net asset value holds over the weekend and ignores debt (real moves are larger).
 */
export function treasuryShadowValue(
  frozenPrice: DecLike,
  holdings: readonly TreasuryHolding[],
): Dec {
  const before = sum(holdings.map((h) => dec(h.amountPerShare).mul(dec(h.priceAtFreeze))));
  const after = sum(holdings.map((h) => dec(h.amountPerShare).mul(dec(h.priceNow))));
  if (before.lte(0)) throw new Error("treasury holdings have no value at the freeze");
  return dec(frozenPrice).mul(after).div(before);
}

/**
 * Sensitivity of the treasury model to leverage: S_beta = O x (1 + beta x r), where r is the move in
 * coin value per share. beta = 1 is the model; beta > 1 approximates net debt or a premium that moves
 * with the coin. Never negative.
 */
export function treasurySensitivity(
  frozenPrice: DecLike,
  holdings: readonly TreasuryHolding[],
  betas: readonly DecLike[] = ["0.5", "1", "1.5", "2"],
): { beta: Dec; value: Dec }[] {
  const o = dec(frozenPrice);
  const r = treasuryShadowValue(1, holdings).minus(1);
  return betas.map((b) => ({ beta: dec(b), value: D.max(ZERO, o.mul(r.mul(dec(b)).plus(1))) }));
}

/** Net asset value per share and the market-to-NAV ratio (mNAV) at a given share price. */
export function treasuryNav(
  sharePrice: DecLike,
  holdings: readonly TreasuryHolding[],
): { navPerShare: Dec; mNav: Dec } {
  const nav = sum(holdings.map((h) => dec(h.amountPerShare).mul(dec(h.priceNow))));
  return { navPerShare: nav, mNav: nav.gt(0) ? dec(sharePrice).div(nav) : new D(NaN) };
}

/**
 * RWA tickers count as "other markets" only off Solana: a ticker whose base (CoinGecko returns the
 * address upper-cased) is one of the stock's Solana wrapper mints is already read as a pool.
 */
export function isOffSolanaTicker(tickerBase: string, solanaMints: readonly string[]): boolean {
  const b = tickerBase.toUpperCase();
  return !solanaMints.some((m) => m.toUpperCase() === b);
}

/** Ticker weight: the 2% depth in USD, the mean of the up and down sides when both exist. */
export function tickerDepthUsd(
  costToMoveUpUsd: DecLike | null | undefined,
  costToMoveDownUsd: DecLike | null | undefined,
): Dec | null {
  const up = costToMoveUpUsd ?? null;
  const dn = costToMoveDownUsd ?? null;
  if (up === null && dn === null) return null;
  if (up === null) return dec(dn!);
  if (dn === null) return dec(up);
  return dec(up).plus(dec(dn)).div(2);
}
