import type { Protocol } from "../types.js";
import type { GuardResult } from "./swap.js";
import type { Simulation } from "./tx.js";

export type FixKind = "repay-from-wallet" | "repay-with-collateral" | "add-collateral";

export interface QuoteSummary {
  inAmountRaw: string;
  outAmountRaw: string;
  minOutAmountRaw: string;
  priceImpact: number;
  route: string;
  quotedAt: number;
}

/** One built, simulated, unsigned transaction for the user's wallet. */
export interface BuiltFix {
  kind: FixKind;
  protocol: Protocol;
  loanId: string;
  owner: string;
  /** Base64 v0 transaction with zeroed signatures; the wallet signs it. */
  txBase64: string;
  sizeBytes: number;
  blockhash: string;
  lastValidBlockHeight: number;
  simulation: Simulation;
  guards: GuardResult[];
  quote?: QuoteSummary;
  flashLoanFee?: string;
  summary?: string;
  builtAt: string;
}

/** A refusal with a plain-English message (guards, missing loan, no route). */
export class FixError extends Error {
  constructor(
    message: string,
    readonly guards: GuardResult[] = [],
  ) {
    super(message);
    this.name = "FixError";
  }
}
