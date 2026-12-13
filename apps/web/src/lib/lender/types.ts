/**
 * Read model for the Lender screen, its report export and its webhook. JSON-safe: every figure is
 * computed with @unfreeze/engine (decimal.js) and turned into a number only here, at the display
 * edge. A missing value is null, never 0. Every shown figure carries a Provenance.
 */
import type { Provenance } from "@/lib/provenance";
import type { Clock, DataMode, Grade } from "@/lib/desk/types";

export interface LenderMarketOption {
  /** Stable key used in ?market=, e.g. "kamino-xstocks". */
  key: string;
  label: string;
  protocol: "kamino" | "jupiter" | "all";
  /** Market pubkeys (Kamino lending market or Jupiter Lend vault). */
  markets: string[];
  /** Stock-backed loans with debt in the latest snapshot. */
  loans: number;
  debtUsd: number;
}

export interface LenderPosition {
  id: string;
  protocol: "kamino" | "jupiter";
  market: string;
  marketName: string;
  /** Wallet; null for a Jupiter Lend position NFT whose holder is resolved on open. */
  owner: string | null;
  /** Stock tickers in the collateral. */
  assets: string[];
  debtSymbols: string[];
  collateralUsd: number;
  debtUsd: number;
  health: { now: number | null; shadow: number | null; conservative: number | null };
  /** Weakest stock: shadow price over its liquidation price, minus one. */
  distance: number | null;
  /** Per share, USD, in the loan's own market. */
  liquidationPrice: number | null;
  liquidationAsset: string | null;
  /** Grade C or no shadow for a stock leg: shown grey, never drives a verdict. */
  lowConfidence: boolean;
  /** Debt already above what the shadow price would lend, still allowed at the frozen price. */
  staleOverUsd: number;
  /** Further borrowing the frozen price still allows that the shadow price would not. */
  staleOpenUsd: number;
  /** /api/lender/open?loan=: resolves the owner and opens /app/position. */
  openHref: string;
  /** Shadow and oracle (per share, the loan's own market) of each stock leg, for the drawers. */
  ratios: { asset: string; shadow: number; oracle: number; grade: Grade | null; share: number }[];
}

export interface ScenarioAssetView {
  asset: string;
  sellUsd: number;
  depth2pctUsd: number | null;
  depthCover: number | null;
  concession: number;
}

export interface ScenarioView {
  gap: number;
  liquidatableDebtUsd: number;
  liquidatableCount: number;
  shortfallUsd: number;
  /** Total stock to sell over total 2% depth of those stocks. */
  depthCover: number | null;
  sellUsd: number;
  assets: ScenarioAssetView[];
  prov: { liquidatable: Provenance; shortfall: Provenance; depthCover: Provenance };
}

export interface AssetStress {
  asset: string;
  name: string;
  grade: Grade | null;
  /** Oracle per share in this market (first market of the selection that holds it). */
  oracle: number | null;
  shadow: number | null;
  bandLow: number | null;
  /** shadow / oracle - 1 in that market. */
  gap: number | null;
  /** band low / oracle - 1. */
  gapConservative: number | null;
  loans: number;
  debtUsd: number;
  collateralUsd: number;
  depth2pctUsd: number | null;
  /** Collateral value of this stock over its 2% depth. */
  depthCover: number | null;
  /** Weekend-safe LTV in this market (docs/track-record.md); null at grade C or without data. */
  safeLtv: number | null;
  /** The market's own max LTV for this stock, beside it. */
  maxLtv: number | null;
  prov: { gap: Provenance; depth: Provenance; safeLtv?: Provenance };
}

export interface SuggestedLimit {
  asset: string;
  kind: "haircut" | "borrow-pause";
  /** Fraction for a haircut. */
  value: number | null;
  text: string;
  prov: Provenance;
}

export interface StaleWallet {
  wallet: string;
  loans: number;
  overUsd: number;
  openUsd: number;
}

export interface LenderData {
  mode: DataMode;
  clock: Clock;
  market: LenderMarketOption;
  markets: LenderMarketOption[];
  /** Minute of the loan snapshot (newest of the protocols in the selection). */
  loansAsOf: string | null;
  computedAt: string;
  totals: {
    loans: number;
    debtUsd: number;
    collateralUsd: number;
    owners: number;
    prov: { debt: Provenance; collateral: Provenance };
  };
  debtAtRisk: { debtUsd: number; count: number; share: number | null; prov: Provenance };
  watch: { debtUsd: number; count: number; prov: Provenance };
  scenarios: ScenarioView[];
  concentration: {
    share: number | null;
    top: { owner: string; debtUsd: number; share: number | null }[];
    prov: Provenance;
  };
  stale: {
    overUsd: number;
    openUsd: number;
    wallets: number;
    byWallet: StaleWallet[];
    prov: { over: Provenance; open: Provenance };
  };
  assets: AssetStress[];
  limits: SuggestedLimit[];
  /** Ranked by health at the shadow price, lowest first; capped (see positionsTotal). */
  positions: LenderPosition[];
  positionsTotal: number;
  lowConfidenceLoans: number;
  notice: string | null;
}
