/**
 * Read models for the Desk and Position screens. JSON-safe: numbers are already computed by
 * @unfreeze/engine (decimal.js) and converted for display only; every figure that is shown has a
 * Provenance next to it. A missing value is null, never 0.
 */
import type { Provenance } from "@/lib/provenance";
import type { ExposureSummary } from "./exposure-core";

export type { AssetExposure, ExposureSummary } from "./exposure-core";

export type DataMode = "live" | "demo";
export type Grade = "A" | "B" | "C";
export type MarketMode = "frozen" | "live" | "fresh" | "stale" | "unknown";
export type FreezePhase = "open" | "frozen" | "between-t1-t2";

export interface Clock {
  /** ISO time the numbers were computed at (the snapshot time in demo mode). */
  now: string;
  phase: FreezePhase;
  freezeStart: string;
  t1: string;
  t2: string;
}

export interface MarketOracle {
  protocol: "kamino" | "jupiter";
  market: string;
  marketName: string;
  /** Kamino reserve or Jupiter vault. */
  reserve: string;
  symbol: string;
  /** Per share, USD. */
  oracle: number | null;
  /** ISO time the oracle price last changed (best evidence). */
  lastChange: string | null;
  mode: MarketMode;
  gap: number | null;
  prov: { oracle: Provenance; gap: Provenance };
}

export interface SourceMix {
  perp: number;
  ticker: number;
  pool: number;
  treasury: number;
}

export interface DeskRow {
  asset: string;
  name: string;
  /** Shadow price per share. */
  shadow: number | null;
  band: [number, number] | null;
  grade: Grade | null;
  sources: number | null;
  mix: SourceMix | null;
  /** The headline market: the first market that holds this asset as collateral. */
  oracle: number | null;
  oracleUpdatedAt: string | null;
  gap: number | null;
  mode: MarketMode;
  markets: MarketOracle[];
  method: "engine" | "recorder-v1" | null;
  asOf: string | null;
  prov: { shadow: Provenance; oracle: Provenance; gap: Provenance; sources: Provenance };
}

export interface DeskData {
  mode: DataMode;
  clock: Clock;
  rows: DeskRow[];
  /** Notice shown above the table (fallbacks, stale recorder). */
  notice: string | null;
  recorder: { lastMinute: string | null; ageSec: number | null } | null;
  /** Open loans per collateral stock and how many slip at the shadow price (recorder loans). */
  exposure?: ExposureSummary | null;
}

export interface SourceRow {
  source: "perp" | "ticker" | "pool" | "treasury";
  venue: string;
  instrument: string;
  /** Per share, after the unit fix. */
  price: number;
  weightUsd: number;
  weightShare: number;
  observedAt: string | null;
  ageSec: number | null;
  basis: "share" | "raw";
  status: "used" | "dropped";
  reason?: string;
  prov: Provenance;
}

export interface AssetDetail {
  mode: DataMode;
  clock: Clock;
  row: DeskRow;
  sources: SourceRow[];
  dropped: { reason: string; count: number }[];
  /** Shadow vs oracle over the last day (or the snapshot), for the sparkline. */
  series: { t: string; shadow: number; low: number; high: number; oracle: number | null }[];
  notice: string | null;
}

export interface LadderPoint {
  label: string;
  price: number;
  kind: "liquidation" | "oracle" | "shadow" | "band-low" | "band-high";
}

export interface LegView {
  symbol: string;
  asset: string | null;
  isStock: boolean;
  /** Shares (stocks) or tokens. */
  amount: number;
  /** Per share or per token, USD. */
  oracle: number | null;
  shadow: number | null;
  band: [number, number] | null;
  grade: Grade | null;
  oracleUpdatedAt: string | null;
  valueOracle: number | null;
  valueShadow: number | null;
  threshold: number | null;
  liquidationPrice: number | null;
  distanceShadow: number | null;
  distanceConservative: number | null;
  ladder: LadderPoint[];
  prov: {
    oracle?: Provenance;
    shadow?: Provenance;
    amount: Provenance;
    liquidationPrice?: Provenance;
    distance?: Provenance;
  };
}

export interface ProbabilityView {
  /** Fraction. */
  p: number;
  studentT: number;
  sampleSize: number;
  weekends: number;
  lowSample: boolean;
  bucket: string;
  hours: number;
  passed: boolean;
  prov: Provenance;
}

export interface FixQuote {
  kind: "repay-from-wallet" | "repay-with-collateral" | "add-collateral";
  feasible: boolean;
  amountUsd: number | null;
  amountToken: number | null;
  asset: string;
  costUsd: number | null;
  healthAfter: number | null;
  reason?: string;
}

export interface LoanView {
  id: string;
  protocol: "kamino" | "jupiter";
  market: string;
  marketName: string;
  owner: string;
  collateral: LegView[];
  debt: { symbol: string; amount: number; valueUsd: number; prov: Provenance }[];
  debtUsd: number;
  collateralUsd: number;
  health: { now: number | null; shadow: number | null; conservative: number | null };
  /** Shadow grade of the weakest stock leg: grade C never drives advice. */
  lowConfidence: boolean;
  probability: { t1: ProbabilityView; t2: ProbabilityView } | null;
  cost: {
    debtRepaidUsd: number;
    penaltyUsd: number;
    concessionUsd: number;
    totalUsd: number;
    shortfall: boolean;
    concession: number;
    concessionMethod: "jupiter-quote" | "depth-model";
    prov: Provenance;
  } | null;
  expectedLoss: { t1: number; t2: number; prov: Provenance } | null;
  fixes: FixQuote[];
  cheapestFix: { kind: FixQuote["kind"]; costUsd: number } | null;
  act: { verdict: "act" | "wait" | "no-advice"; text: string; prov: Provenance };
  bindingCheckpoint: "T1" | "T2";
  prov: {
    healthNow: Provenance;
    healthShadow: Provenance;
    healthConservative: Provenance;
    debt: Provenance;
    collateral: Provenance;
  };
}

export interface PositionData {
  mode: DataMode;
  clock: Clock;
  wallet: string;
  loans: LoanView[];
  /** Loans without stock collateral that were skipped. */
  skipped: number;
  errors: string[];
  notice: string | null;
  readAt: string;
}

export interface DemoWallet {
  owner: string;
  label: string;
  protocol: "kamino" | "jupiter";
}
