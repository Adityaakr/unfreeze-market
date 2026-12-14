/**
 * Read models for the Cover screen. JSON-safe; USD amounts are numbers for display only (the
 * signed quote and the transaction carry exact USDC base units).
 */
import type { DataMode, Grade } from "@/lib/desk/types";
import type { Provenance } from "@/lib/provenance";

/** Stocks listed in the devnet pool (docs/cover.md). */
export const COVER_STOCKS = ["NVDA", "TSLA", "SPY", "QQQ", "AAPL", "GOOGL", "MSTR", "META"] as const;
export type CoverStock = (typeof COVER_STOCKS)[number];

export interface CoverTermsInput {
  stock: CoverStock;
  /** Basis points of drop from the reference close. */
  strikeBps: number;
  widthBps: number;
  /** Whole USDC. */
  notional: number;
}

export interface CoverSeriesView {
  address: string;
  stock: string;
  freeze: string;
  settle: string;
  status: "open" | "frozen" | "settled" | "void";
  /** USD per share, once the settler marked the freeze. */
  referenceClose: number | null;
  policies: number;
  explorer: string;
}

export interface CoverPoolView {
  address: string;
  capitalUsd: number;
  lockedUsd: number;
  stockCapUsd: number;
  stockExposureUsd: number;
  /** Largest new maximum payout the pool can take on this stock. */
  maxNewPayoutUsd: number;
}

export interface CoverPricingView {
  method: "conditional" | "unconditional";
  methodText: string;
  premiumUsd: number;
  fairUsd: number;
  stressUsd: number;
  lambda: number;
  utilisation: number;
  probAnyPayout: number;
  expectedPayoutUsd: number;
  maxPayoutUsd: number;
  scenarios: number;
  tDf: number;
  prov: { premium: Provenance; prob: Provenance; expected: Provenance; max: Provenance };
}

export interface GapBin {
  /** Move from Friday close to Monday open, as a fraction (negative = drop). */
  from: number;
  to: number;
  count: number;
}

export interface CoverView {
  mode: DataMode;
  now: string;
  terms: CoverTermsInput;
  series: CoverSeriesView | null;
  pool: CoverPoolView | null;
  pricing: CoverPricingView | null;
  /** Why there is no price or no sale (no series on sale, over capacity, bad terms). */
  refusal: string | null;
  shadow: { price: number; bandLow: number; bandHigh: number; grade: Grade; asOf: string | null; reference: number | null } | null;
  curve: { drop: number; payout: number }[];
  histogram: { bins: GapBin[]; n: number; first: string; last: string; sigma: number };
  largest: { close: string; open: string; pct: number }[];
  trustNote: string;
  programId: string;
  usdcMint: string;
  notice: string | null;
}

export interface CoverPolicyView {
  address: string;
  series: string;
  stock: string;
  notionalUsd: number;
  strikeBps: number;
  widthBps: number;
  premiumUsd: number;
  maxPayoutUsd: number;
  claimed: boolean;
  /** Paid if claimed; otherwise owed by a settled (or refunded by a void) series, 0 before. */
  payoutUsd: number;
  boughtAt: string;
  seriesStatus: string | null;
  settle: string | null;
  explorer: string;
}
