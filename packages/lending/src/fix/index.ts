// One entry point for the fix screen: builds and simulates the three repair options for a loan.
import Decimal from "decimal.js";
import type { Loan } from "../types.js";
import {
  buildJupiterAddCollateral,
  buildJupiterRepay,
  buildJupiterRepayWithCollateral,
} from "./jupiter-lend.js";
import {
  buildKaminoAddCollateral,
  buildKaminoRepay,
  buildKaminoRepayWithCollateral,
} from "./kamino.js";
import { FixError, type BuiltFix, type FixKind } from "./types.js";

export interface FixOptionsInput {
  /** Debt to repay, in debt-token units (e.g. "250.5" USDC). */
  repayAmount?: string;
  /** Collateral to add, in protocol units of the stock token (raw / 10^decimals). */
  addCollateralAmount?: string;
  /** Debt leg to repay; defaults to the largest. */
  debtMint?: string;
  /** Collateral leg to sell or add; defaults to the largest stock leg. */
  collateralMint?: string;
  /** Live shadow price per share of that collateral (enables the 1.5% guard). */
  shadowPricePerShare?: string;
  kinds?: FixKind[];
}

export type FixOption = BuiltFix | { kind: FixKind; error: string };

function toRaw(amount: string, decimals: number): bigint {
  return BigInt(new Decimal(amount).mul(new Decimal(10).pow(decimals)).floor().toFixed(0));
}

function parseJupId(id: string): { vaultId: number; nftId: number } {
  const [, v, n] = id.split(":");
  return { vaultId: Number(v), nftId: Number(n) };
}

/** Builds one fix. Throws FixError with a plain-English message on refusal. */
export async function buildFix(
  loan: Loan,
  kind: FixKind,
  input: FixOptionsInput,
): Promise<BuiltFix> {
  const debt =
    loan.debt.find((d) => d.mint === input.debtMint) ??
    [...loan.debt].sort((a, b) => new Decimal(b.valueUsd).cmp(a.valueUsd))[0];
  const coll =
    loan.collateral.find((c) => c.mint === input.collateralMint) ??
    [...loan.collateral].sort(
      (a, b) => Number(b.isStock) - Number(a.isStock) || new Decimal(b.valueUsd).cmp(a.valueUsd),
    )[0];
  if (!coll) throw new FixError("This loan has no collateral.");
  const shadow = input.shadowPricePerShare
    ? { shadowPricePerShare: input.shadowPricePerShare, collateralMultiplier: coll.multiplier }
    : {};
  if (kind !== "add-collateral") {
    if (!debt) throw new FixError("This loan has no debt to repay.");
    if (!input.repayAmount || new Decimal(input.repayAmount).lte(0))
      throw new FixError("Enter an amount to repay.");
  } else if (!input.addCollateralAmount || new Decimal(input.addCollateralAmount).lte(0)) {
    throw new FixError("Enter an amount of collateral to add.");
  }
  if (loan.protocol === "kamino") {
    const base = { market: loan.market, obligation: loan.id };
    switch (kind) {
      case "repay-from-wallet":
        return buildKaminoRepay({
          ...base,
          debtMint: debt!.mint,
          amountRaw: toRaw(input.repayAmount!, debt!.decimals),
        });
      case "add-collateral":
        return buildKaminoAddCollateral({
          ...base,
          collateralMint: coll.mint,
          amountRaw: toRaw(input.addCollateralAmount!, coll.decimals),
        });
      case "repay-with-collateral":
        return buildKaminoRepayWithCollateral({
          ...base,
          debtMint: debt!.mint,
          collateralMint: coll.mint,
          repayAmount: input.repayAmount!,
          ...shadow,
        });
    }
  }
  const { vaultId, nftId } = parseJupId(loan.id);
  if (!loan.owner)
    throw new FixError("The loan owner is unknown; open the loan from the wallet view.");
  const base = { vaultId, nftId, owner: loan.owner };
  switch (kind) {
    case "repay-from-wallet":
      return buildJupiterRepay({ ...base, amountRaw: toRaw(input.repayAmount!, debt!.decimals) });
    case "add-collateral":
      return buildJupiterAddCollateral({
        ...base,
        amountRaw: toRaw(input.addCollateralAmount!, coll.decimals),
      });
    case "repay-with-collateral":
      return buildJupiterRepayWithCollateral({
        ...base,
        repayAmount: input.repayAmount!,
        ...shadow,
      });
  }
}

/** Builds and simulates every requested option; refusals come back as `{ kind, error }`. */
export async function buildFixOptions(loan: Loan, input: FixOptionsInput): Promise<FixOption[]> {
  const kinds =
    input.kinds ?? (["repay-from-wallet", "repay-with-collateral", "add-collateral"] as FixKind[]);
  const out: FixOption[] = [];
  for (const kind of kinds) {
    try {
      out.push(await buildFix(loan, kind, input));
    } catch (e) {
      out.push({
        kind,
        error:
          e instanceof FixError ? e.message : `Could not build this fix: ${(e as Error).message}`,
      });
    }
  }
  return out;
}

export * from "./types.js";
export * from "./swap.js";
export * from "./tx.js";
export * from "./errors.js";
export {
  buildKaminoRepay,
  buildKaminoAddCollateral,
  buildKaminoRepayWithCollateral,
} from "./kamino.js";
export {
  buildJupiterRepay,
  buildJupiterAddCollateral,
  buildJupiterRepayWithCollateral,
} from "./jupiter-lend.js";
