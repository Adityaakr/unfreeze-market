import { D, dec, ZERO, type Dec, type DecLike } from "./decimal";
import { debtValue, weightedCollateral, type Loan, type PriceMap } from "./health";

/** Default target: health 1.25 at the conservative shadow price. */
export const DEFAULT_TARGET_HEALTH = new D("1.25");

export interface FixInput {
  loan: Loan;
  /** Conservative shadow prices (band low) per stock asset. */
  prices: PriceMap;
  targetHealth?: DecLike;
  /** Network fee in USD for a one-transaction fix. */
  networkFeeUsd?: DecLike;
  /** Repay with collateral: which collateral asset is sold. Default: the largest stock leg. */
  sellAsset?: string;
  /** Swap cost c as a fraction (price impact + fees), and the flash-loan fee as a fraction. */
  swapCost?: DecLike;
  flashFee?: DecLike;
  /** Add collateral: which asset is added, its price and threshold. Default: more of the sell asset. */
  addAsset?: { asset: string; price: DecLike; liquidationThreshold: DecLike };
}

export type FixKind = "repay-from-wallet" | "repay-with-collateral" | "add-collateral";

export interface FixOption {
  kind: FixKind;
  /** False when the option cannot reach the target (for example, selling collateral cannot help). */
  feasible: boolean;
  /** USD amount: debt repaid, collateral sold, or collateral added. */
  amountUsd: Dec;
  /** Token amount (UI units) of the asset moved, when priced. */
  amountToken: Dec | null;
  asset: string;
  costUsd: Dec;
  /** Health after the fix at the prices used for sizing. */
  healthAfter: Dec | null;
  reason?: string;
}

export interface FixResult {
  targetHealth: Dec;
  healthBefore: Dec | null;
  /** A: threshold-weighted collateral at the sizing prices. */
  weightedCollateralUsd: Dec;
  debtUsd: Dec;
  options: FixOption[];
  /** Cheapest feasible option's cost. */
  cheapestCostUsd: Dec | null;
}

function priceFor(loan: Loan, prices: PriceMap, asset: string): Dec {
  const o = prices[asset];
  if (o !== undefined) return dec(o);
  const leg = loan.collateral.find((c) => c.asset === asset);
  if (!leg) throw new Error(`asset ${asset} not in loan`);
  return dec(leg.oraclePrice);
}

/**
 * Size the three fixes that bring health to H_t. With A the threshold-weighted collateral value and D
 * the debt at the sizing prices:
 *   repay from wallet:      x = D - A / H_t
 *   add collateral:         y = (H_t x D - A) / theta_add                       (USD of collateral)
 *   repay with collateral:  s = (H_t x D - A) / (H_t x (1 - c) - theta_sell)    (USD of collateral sold)
 * where c is the swap cost plus the flash fee. Selling collateral only helps when H_t(1 - c) > theta.
 */
export function sizeFixes(input: FixInput): FixResult {
  const { loan, prices } = input;
  const Ht = dec(input.targetHealth ?? DEFAULT_TARGET_HEALTH);
  const fee = dec(input.networkFeeUsd ?? "0.01");
  const A = weightedCollateral(loan, prices);
  const Dv = debtValue(loan);
  const hBefore = Dv.gt(0) ? A.div(Dv) : null;
  const need = Ht.mul(Dv).minus(A); // threshold-weighted value missing at the target
  const options: FixOption[] = [];
  const debtAsset = loan.debt[0]?.asset ?? "USDC";
  const healthy = need.lte(0);

  // Repay from wallet.
  // x is risk-weighted debt; with a borrow factor bf the tokens repaid are x / (price x bf).
  const x = healthy ? ZERO : Dv.minus(A.div(Ht));
  const d0 = loan.debt[0];
  const repayTokens = d0 ? x.div(dec(d0.price).mul(dec(d0.borrowFactor ?? 1))) : null;
  options.push({
    kind: "repay-from-wallet",
    feasible: true,
    amountUsd: d0 && repayTokens ? repayTokens.mul(dec(d0.price)) : x,
    amountToken: repayTokens,
    asset: debtAsset,
    costUsd: healthy ? ZERO : fee,
    healthAfter: Dv.minus(x).gt(0) ? A.div(Dv.minus(x)) : null,
  });

  // Repay with collateral.
  const stockLegs = loan.collateral
    .filter((c) => c.isStock)
    .map((c) => ({ c, v: dec(c.amount).mul(priceFor(loan, prices, c.asset)) }))
    .sort((a, b) => b.v.cmp(a.v));
  const sellAsset = input.sellAsset ?? stockLegs[0]?.c.asset ?? loan.collateral[0]?.asset;
  if (sellAsset !== undefined) {
    const leg = loan.collateral.find((c) => c.asset === sellAsset)!;
    const theta = dec(leg.liquidationThreshold);
    const c = dec(input.swapCost ?? "0.003").plus(dec(input.flashFee ?? "0"));
    const denom = Ht.mul(new D(1).minus(c)).minus(theta);
    const p = priceFor(loan, prices, sellAsset);
    const held = dec(leg.amount).mul(p);
    if (healthy) {
      options.push({
        kind: "repay-with-collateral",
        feasible: true,
        amountUsd: ZERO,
        amountToken: ZERO,
        asset: sellAsset,
        costUsd: ZERO,
        healthAfter: hBefore,
      });
    } else if (denom.lte(0)) {
      options.push({
        kind: "repay-with-collateral",
        feasible: false,
        amountUsd: ZERO,
        amountToken: null,
        asset: sellAsset,
        costUsd: ZERO,
        healthAfter: hBefore,
        reason: "selling this collateral cannot raise health to the target at this swap cost",
      });
    } else {
      const s = need.div(denom);
      const ok = s.lte(held);
      const after = Dv.minus(s.mul(new D(1).minus(c)));
      options.push({
        kind: "repay-with-collateral",
        feasible: ok,
        amountUsd: s,
        amountToken: s.div(p),
        asset: sellAsset,
        costUsd: s.mul(c).plus(fee),
        healthAfter: after.gt(0) ? A.minus(s.mul(theta)).div(after) : null,
        ...(ok ? {} : { reason: "needs more collateral than the loan holds" }),
      });
    }
  }

  // Add collateral.
  const add =
    input.addAsset ??
    (sellAsset !== undefined
      ? {
          asset: sellAsset,
          price: priceFor(loan, prices, sellAsset),
          liquidationThreshold: loan.collateral.find((c) => c.asset === sellAsset)!
            .liquidationThreshold,
        }
      : undefined);
  if (add) {
    const theta = dec(add.liquidationThreshold);
    const y = healthy ? ZERO : need.div(theta);
    options.push({
      kind: "add-collateral",
      feasible: theta.gt(0),
      amountUsd: y,
      amountToken: y.div(dec(add.price)),
      asset: add.asset,
      costUsd: healthy ? ZERO : fee,
      healthAfter: Dv.gt(0) ? A.plus(y.mul(theta)).div(Dv) : null,
    });
  }

  const feasible = options.filter((o) => o.feasible);
  const cheapest = feasible.length
    ? feasible.reduce((m, o) => (o.costUsd.lt(m) ? o.costUsd : m), feasible[0]!.costUsd)
    : null;
  return {
    targetHealth: Ht,
    healthBefore: hBefore,
    weightedCollateralUsd: A,
    debtUsd: Dv,
    options,
    cheapestCostUsd: cheapest,
  };
}

/** Swap guards from the spec: slippage cap, price-impact cap, distance from the shadow price, quote age. */
export const SWAP_GUARDS = {
  maxSlippageBps: 50,
  maxPriceImpact: new D("0.02"),
  maxQuoteVsShadow: new D("0.015"),
  maxQuoteAgeSec: 20,
} as const;

export interface SwapQuoteCheck {
  priceImpact: DecLike;
  /** Effective price of the quote, per share. */
  quotePrice: DecLike;
  shadowPrice: DecLike;
  quotedAtSec: number;
  nowSec: number;
}

/** Reasons to refuse or re-quote a swap leg; empty when it passes. */
export function checkSwapQuote(q: SwapQuoteCheck): string[] {
  const out: string[] = [];
  if (dec(q.priceImpact).gt(SWAP_GUARDS.maxPriceImpact)) out.push("price impact above 2%");
  if (dec(q.quotePrice).div(dec(q.shadowPrice)).minus(1).abs().gt(SWAP_GUARDS.maxQuoteVsShadow)) {
    out.push("quote more than 1.5% from the shadow price");
  }
  if (q.nowSec - q.quotedAtSec > SWAP_GUARDS.maxQuoteAgeSec)
    out.push("quote older than 20 seconds: re-quote");
  return out;
}
