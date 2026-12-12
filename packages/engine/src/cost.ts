import { D, dec, minDec, ZERO, type Dec, type DecLike } from "./decimal";

/**
 * Average price concession for selling `sellUsd` into a book with `depth2pctUsd` sellable within 2%,
 * under a linear price-impact model: the marginal price falls 2% per depth sold, so the average
 * concession is half the final impact, 0.01 x sell / depth. Capped at `cap` (default 50%).
 */
export function concessionFromDepth(
  sellUsd: DecLike,
  depth2pctUsd: DecLike | null,
  cap: DecLike = "0.5",
): Dec {
  const s = dec(sellUsd);
  if (s.lte(0)) return ZERO;
  if (depth2pctUsd === null || dec(depth2pctUsd).lte(0)) return dec(cap);
  return minDec(s.div(dec(depth2pctUsd)).mul("0.01"), cap);
}

/** Concession implied by a swap quote: 1 - out / (in x reference price), floored at zero. */
export function concessionFromQuote(
  inAmount: DecLike,
  outUsd: DecLike,
  referencePrice: DecLike,
): Dec {
  const fair = dec(inAmount).mul(dec(referencePrice));
  if (fair.lte(0)) return ZERO;
  return D.max(ZERO, new D(1).minus(dec(outUsd).div(fair)));
}

export interface LiquidationCostInput {
  /** Risk-weighted debt D at the time of liquidation, USD. */
  debtUsd: DecLike;
  /** Share of the debt a liquidator may repay in one go (Kamino close factor); 1 = full. */
  closeFactor: DecLike;
  /** Liquidation bonus (penalty) as a fraction of the debt repaid. */
  liquidationBonus: DecLike;
  /** Price concession on selling the seized collateral, fraction (from a Jupiter quote or depth). */
  concession: DecLike;
}

export interface LiquidationCost {
  debtRepaidUsd: Dec;
  /** Collateral handed to the liquidator: debt repaid x (1 + bonus). */
  collateralSeizedUsd: Dec;
  /** Borrower's penalty: bonus x debt repaid. */
  penaltyUsd: Dec;
  /** Value lost selling the seized collateral at current depth. */
  concessionUsd: Dec;
  /** What the sale of the seized collateral brings in. */
  saleProceedsUsd: Dec;
  /** Lender flag: sale proceeds would not cover the debt repaid. */
  shortfall: boolean;
  shortfallUsd: Dec;
}

/** Cost if a liquidation happens at the checkpoint. */
export function liquidationCost(i: LiquidationCostInput): LiquidationCost {
  const repaid = dec(i.debtUsd).mul(minDec(dec(i.closeFactor), 1));
  const seized = repaid.mul(dec(i.liquidationBonus).plus(1));
  const penalty = repaid.mul(dec(i.liquidationBonus));
  const concession = seized.mul(dec(i.concession));
  const proceeds = seized.minus(concession);
  const shortfallUsd = D.max(ZERO, repaid.minus(proceeds));
  return {
    debtRepaidUsd: repaid,
    collateralSeizedUsd: seized,
    penaltyUsd: penalty,
    concessionUsd: concession,
    saleProceedsUsd: proceeds,
    shortfall: shortfallUsd.gt(0),
    shortfallUsd,
  };
}

/** Expected loss = probability x (penalty + concession). */
export function expectedLoss(
  probability: number,
  cost: Pick<LiquidationCost, "penaltyUsd" | "concessionUsd">,
): Dec {
  const p = Math.min(1, Math.max(0, probability));
  return cost.penaltyUsd.plus(cost.concessionUsd).mul(p);
}

/** The borrower's rule: act when the expected loss of waiting exceeds the cost of the cheapest fix. */
export function shouldAct(expectedLossUsd: DecLike, cheapestFixCostUsd: DecLike | null): boolean {
  if (cheapestFixCostUsd === null) return false;
  return dec(expectedLossUsd).gt(dec(cheapestFixCostUsd));
}
