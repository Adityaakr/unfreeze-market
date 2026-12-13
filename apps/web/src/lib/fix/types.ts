/**
 * Read models for the Fix screen. JSON-safe. Sizing comes from @unfreeze/engine `sizeFixes` at the
 * chosen target health on the conservative shadow price (band low); transactions from
 * @unfreeze/lending builders, simulated on mainnet and never signed by the server.
 */
import type { DataMode, LoanView } from "@/lib/desk/types";
import type { Provenance } from "@/lib/provenance";

export type FixKind = "repay-from-wallet" | "repay-with-collateral" | "add-collateral";

export const FIX_KINDS: FixKind[] = ["repay-from-wallet", "repay-with-collateral", "add-collateral"];

export const FIX_TEXT: Record<FixKind, { label: string; how: string; fits: string; cost: string }> = {
  "repay-from-wallet": {
    label: "Repay from wallet",
    how: "Repay part of the debt with stablecoins already in the wallet.",
    fits: "The wallet holds the debt token.",
    cost: "Network fee",
  },
  "repay-with-collateral": {
    label: "Repay with collateral",
    how: "Flash-borrow, repay, withdraw the freed stock, sell it on Jupiter and repay the flash loan, in one transaction.",
    fits: "There are no spare stablecoins.",
    cost: "Swap cost at weekend depth plus the flash fee",
  },
  "add-collateral": {
    label: "Add collateral",
    how: "Deposit more of the same stock into the loan.",
    fits: "The wallet holds more of the stock.",
    cost: "Network fee",
  },
};

export interface FixPlanOption {
  kind: FixKind;
  feasible: boolean;
  reason: string | null;
  /** Asset moved: the debt token (repay), or the stock sold / added. */
  asset: string;
  /** Tokens: debt repaid, shares sold, or shares added. */
  amountToken: number | null;
  amountUsd: number;
  /** For repay with collateral: debt repaid from the sale. */
  repayToken: number | null;
  costUsd: number;
  /** Health after the fix: at the oracle, at the shadow price, at the band low. */
  after: { now: number | null; shadow: number | null; conservative: number | null };
  prov: { amount: Provenance; cost: Provenance; after: Provenance };
}

export interface FixPlan {
  mode: DataMode;
  wallet: string;
  loan: LoanView;
  target: number;
  /** Prices the sizing used: conservative shadow, or the oracle when the shadow is grade C / missing. */
  sizingBasis: "band-low" | "oracle";
  needed: boolean;
  options: FixPlanOption[];
  /** Expected loss of waiting (by the binding checkpoint), next to the cost of acting. */
  waitingLossUsd: number | null;
  notice: string | null;
  readAt: string;
}

export interface TxProgram {
  id: string;
  name: string;
}

export interface FixBuildResult {
  kind: FixKind;
  ok: boolean;
  /** Plain-English refusal when the builder refused (no transaction). */
  error?: string;
  txBase64?: string;
  sizeBytes?: number;
  blockhash?: string;
  lastValidBlockHeight?: number;
  simulation?: { ok: boolean; message: string; unitsConsumed: number | null; logs: string[] };
  guards?: { name: string; ok: boolean; detail: string }[];
  quote?: {
    inAmount: string;
    outAmount: string;
    minOutAmount: string;
    priceImpact: number;
    route: string;
    quotedAt: number;
  };
  programs?: TxProgram[];
  feePayer?: string;
  instructions?: number;
  summary?: string;
  /** Builder input actually used (debt tokens or protocol units). */
  input: { repayAmount?: string; addCollateralAmount?: string };
  builtAt: string;
}
