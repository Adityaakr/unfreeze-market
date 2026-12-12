import Decimal from "decimal.js";
import type { QuoteRow } from "./types";

/**
 * Preliminary shadow price, computed by the recorder so every stored minute has one.
 * Follows the spec: drop stale/anomalous/thin quotes, per-share units, weighted median,
 * weighted 10th-90th percentile band, grade A/B/C, treasury model only when weights are thin.
 * @unfreeze/engine is the reference implementation; rows from here carry method "recorder-v1".
 */
export const SHADOW_METHOD = "recorder-v1";

export const RULES = {
  perpStaleMs: 10 * 60_000,
  poolStaleMs: 30 * 60_000,
  tickerStaleMs: 30 * 60_000,
  minPoolReserveUsd: 25_000,
  poolWeightCapUsd: 2_000_000,
  perpWeightCapUsd: 20_000_000,
  /** Not in the spec; without it Ondo's RFQ venue (~$700M "depth") outweighs every other market. */
  tickerWeightCapUsd: 2_000_000,
  treasuryBelowUsd: 250_000,
};

export interface WeightedQuote {
  source: QuoteRow["source"];
  venue: string;
  instrument: string;
  perShare: Decimal;
  weight: Decimal;
}

export interface ShadowResult {
  price: Decimal | null;
  bandLow: Decimal | null;
  bandHigh: Decimal | null;
  grade: "A" | "B" | "C" | null;
  sources: number;
  totalWeightUsd: Decimal;
  usedTreasuryModel: boolean;
  dropped: Record<string, number>;
  used: { source: string; venue: string; instrument: string; perShare: string; weight: string }[];
}

/**
 * Price basis of an onchain quote. CoinGecko onchain prices are per share for most deep xStocks pools
 * but per raw token for others (STRCx pools sat at perp x 1.114 = its multiplier on 2026-12-12).
 * With a per-share reference (perps/CEX tickers), pick the basis whose implied ratio is closer.
 */
export function quoteBasis(price: number, multiplier: number | null, reference: number | null): "ui" | "raw" {
  if (!multiplier || Math.abs(multiplier - 1) < 0.0005 || !reference || !(reference > 0)) return "ui";
  const r = price / reference;
  return Math.abs(r - multiplier) < Math.abs(r - 1) ? "raw" : "ui";
}

function referencePrice(quotes: QuoteRow[], now: Date): number | null {
  const ref = quotes
    .filter((q) => (q.source === "perp" || q.source === "ticker") && q.priceUsd && q.priceUsd > 0 && !q.anomaly && !q.stale)
    .filter((q) => !q.observedAt || now.getTime() - q.observedAt.getTime() <= (q.source === "perp" ? RULES.perpStaleMs : RULES.tickerStaleMs))
    .map((q) => ({ perShare: new Decimal(q.priceUsd!), weight: new Decimal(Math.max(1, Math.min(q.weightUsd ?? 1, RULES.tickerWeightCapUsd))) }));
  return weightedQuantile(ref, 0.5)?.toNumber() ?? null;
}

export function selectQuotes(quotes: QuoteRow[], now: Date): { kept: WeightedQuote[]; dropped: Record<string, number> } {
  const reference = referencePrice(quotes, now);
  const kept: WeightedQuote[] = [];
  const dropped: Record<string, number> = {};
  const drop = (why: string) => {
    dropped[why] = (dropped[why] ?? 0) + 1;
  };
  for (const q of quotes) {
    if (q.source !== "pool" && q.source !== "ticker" && q.source !== "perp") continue;
    if (q.priceUsd === null || !(q.priceUsd > 0)) {
      drop("no_price");
      continue;
    }
    if (q.anomaly) {
      drop("anomaly");
      continue;
    }
    const age = q.observedAt ? now.getTime() - q.observedAt.getTime() : null;
    let weight: number | null = q.weightUsd;
    if (q.source === "perp") {
      if (age === null || age > RULES.perpStaleMs) {
        drop("perp_stale");
        continue;
      }
      weight = weight === null ? null : Math.min(weight, RULES.perpWeightCapUsd);
    } else if (q.source === "pool") {
      if (q.stale || (age !== null && age > RULES.poolStaleMs)) {
        drop("pool_stale");
        continue;
      }
      if (weight === null || weight < RULES.minPoolReserveUsd) {
        drop("pool_thin");
        continue;
      }
      weight = Math.min(weight, RULES.poolWeightCapUsd);
    } else {
      if (q.stale || (age !== null && age > RULES.tickerStaleMs)) {
        drop("ticker_stale");
        continue;
      }
      weight = weight === null ? null : Math.min(weight, RULES.tickerWeightCapUsd);
    }
    if (weight === null || !(weight > 0)) {
      drop("no_weight");
      continue;
    }
    const basis = quoteBasis(q.priceUsd, q.multiplier, reference);
    const m = basis === "raw" && q.multiplier && q.multiplier > 0 ? q.multiplier : 1;
    kept.push({
      source: q.source,
      venue: q.venue,
      instrument: q.instrument,
      perShare: new Decimal(q.priceUsd).div(m),
      weight: new Decimal(weight),
    });
  }
  return { kept, dropped };
}

/** Weighted quantile: the first price whose cumulative weight reaches q of the total. */
export function weightedQuantile(items: { perShare: Decimal; weight: Decimal }[], q: number): Decimal | null {
  if (items.length === 0) return null;
  const sorted = [...items].sort((a, b) => a.perShare.cmp(b.perShare));
  const total = sorted.reduce((s, x) => s.add(x.weight), new Decimal(0));
  if (total.lte(0)) return null;
  const target = total.mul(q);
  let cum = new Decimal(0);
  for (const x of sorted) {
    cum = cum.add(x.weight);
    if (cum.gte(target)) return x.perShare;
  }
  return sorted[sorted.length - 1]!.perShare;
}

export function grade(sources: number, hasPerp: boolean, bandPct: Decimal | null): "A" | "B" | "C" {
  if (bandPct === null) return "C";
  if (sources >= 3 && hasPerp && bandPct.lt(1)) return "A";
  if (sources >= 2 && bandPct.lte(3)) return "B";
  return "C";
}

export interface TreasuryInput {
  /** Frozen oracle price O. */
  oraclePrice: Decimal;
  /** Coins per share a. */
  amountPerShare: Decimal;
  /** Coin price now C. */
  coinNow: Decimal;
  /** Coin price when the oracle froze. */
  coinAtFreeze: Decimal;
}

/** Treasury-company model: S = O + a * (C_now - C_freeze). Capped at grade B. */
export function treasuryShadow(t: TreasuryInput): Decimal {
  return t.oraclePrice.add(t.amountPerShare.mul(t.coinNow.sub(t.coinAtFreeze)));
}

export function computeShadow(quotes: QuoteRow[], now: Date, treasury?: TreasuryInput | null): ShadowResult {
  const { kept, dropped } = selectQuotes(quotes, now);
  const totalWeight = kept.reduce((s, x) => s.add(x.weight), new Decimal(0));
  const used = kept.map((k) => ({ source: k.source, venue: k.venue, instrument: k.instrument, perShare: k.perShare.toString(), weight: k.weight.toString() }));
  if (totalWeight.lt(RULES.treasuryBelowUsd) && treasury) {
    const price = treasuryShadow(treasury);
    return { price, bandLow: price, bandHigh: price, grade: "B", sources: kept.length + 1, totalWeightUsd: totalWeight, usedTreasuryModel: true, dropped, used };
  }
  if (kept.length === 0) {
    return { price: null, bandLow: null, bandHigh: null, grade: null, sources: 0, totalWeightUsd: totalWeight, usedTreasuryModel: false, dropped, used };
  }
  const price = weightedQuantile(kept, 0.5)!;
  const lo = weightedQuantile(kept, 0.1)!;
  const hi = weightedQuantile(kept, 0.9)!;
  const bandPct = hi.sub(lo).div(price).mul(100);
  const hasPerp = kept.some((k) => k.source === "perp");
  return { price, bandLow: lo, bandHigh: hi, grade: grade(kept.length, hasPerp, bandPct), sources: kept.length, totalWeightUsd: totalWeight, usedTreasuryModel: false, dropped, used };
}

export function gapPct(shadow: Decimal | null, oracle: Decimal | null): Decimal | null {
  if (!shadow || !oracle || oracle.lte(0)) return null;
  return shadow.div(oracle).sub(1).mul(100);
}
