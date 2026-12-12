import { D, dec, sum, type Dec, type DecLike } from "./decimal";

/** One collateral leg of a loan. Amounts in UI units (shares for stocks), prices per UI unit. */
export interface CollateralLeg {
  /** Asset key, e.g. the mint or a symbol. */
  asset: string;
  amount: DecLike;
  /** Price the lending market uses (oracle), per UI unit. */
  oraclePrice: DecLike;
  /** Liquidation threshold theta (Kamino liquidation LTV, Jupiter liquidation threshold), fraction. */
  liquidationThreshold: DecLike;
  /** Max LTV for new borrows, fraction. Defaults to the liquidation threshold. */
  maxLtv?: DecLike;
  /** True for a tokenized stock: repriced at the shadow price. Other collateral keeps its oracle price. */
  isStock: boolean;
}

export interface DebtLeg {
  asset: string;
  amount: DecLike;
  /** Price per UI unit (about 1 for stablecoins). */
  price: DecLike;
  /** Kamino borrow factor (debt weight); default 1. */
  borrowFactor?: DecLike;
}

export interface Loan {
  id: string;
  owner: string;
  market: string;
  collateral: CollateralLeg[];
  debt: DebtLeg[];
}

/** Price overrides per asset (per UI unit), e.g. shadow prices. */
export type PriceMap = Readonly<Record<string, DecLike>>;

/** D: risk-weighted debt in dollars, sum(amount x price x borrowFactor). */
export function debtValue(loan: Loan): Dec {
  return sum(
    loan.debt.map((d) =>
      dec(d.amount)
        .mul(dec(d.price))
        .mul(dec(d.borrowFactor ?? 1)),
    ),
  );
}

function priceOf(c: CollateralLeg, prices?: PriceMap): Dec {
  const o = prices?.[c.asset];
  return o !== undefined && c.isStock ? dec(o) : dec(c.oraclePrice);
}

/** Collateral market value at the given prices (oracle where none given). */
export function collateralValue(loan: Loan, prices?: PriceMap): Dec {
  return sum(loan.collateral.map((c) => dec(c.amount).mul(priceOf(c, prices))));
}

/** A: threshold-weighted collateral value, sum(n x p x theta). */
export function weightedCollateral(loan: Loan, prices?: PriceMap): Dec {
  return sum(
    loan.collateral.map((c) =>
      dec(c.amount).mul(priceOf(c, prices)).mul(dec(c.liquidationThreshold)),
    ),
  );
}

/** Borrowing capacity, sum(n x p x maxLtv). */
export function borrowCapacity(loan: Loan, prices?: PriceMap): Dec {
  return sum(
    loan.collateral.map((c) =>
      dec(c.amount)
        .mul(priceOf(c, prices))
        .mul(dec(c.maxLtv ?? c.liquidationThreshold)),
    ),
  );
}

/**
 * Health H = sum(n x p x theta) / D. Liquidatable when H < 1. Infinity (as null) when there is no debt.
 */
export function health(loan: Loan, prices?: PriceMap): Dec | null {
  const d = debtValue(loan);
  if (d.lte(0)) return null;
  return weightedCollateral(loan, prices).div(d);
}

/** Loan-to-value, debt over collateral value (for reconciling with the protocol's own figure). */
export function loanToValue(loan: Loan, prices?: PriceMap): Dec | null {
  const c = collateralValue(loan, prices);
  if (c.lte(0)) return null;
  return sum(loan.debt.map((d) => dec(d.amount).mul(dec(d.price)))).div(c);
}

/**
 * Liquidation price of collateral asset j: the price at which H = 1 with every other price held,
 *   p*_j = (D - sum_{i != j} n_i p_i theta_i) / (n_j theta_j).
 * null when the asset is absent or the rest of the collateral already covers the debt (p* <= 0).
 */
export function liquidationPrice(loan: Loan, asset: string, prices?: PriceMap): Dec | null {
  const legs = loan.collateral.filter((c) => c.asset === asset);
  if (legs.length === 0) return null;
  const nTheta = sum(legs.map((c) => dec(c.amount).mul(dec(c.liquidationThreshold))));
  if (nTheta.lte(0)) return null;
  const others = sum(
    loan.collateral
      .filter((c) => c.asset !== asset)
      .map((c) => dec(c.amount).mul(priceOf(c, prices)).mul(dec(c.liquidationThreshold))),
  );
  const p = debtValue(loan).minus(others).div(nTheta);
  return p.gt(0) ? p : null;
}

/** Distance to liquidation: price / p* - 1. Negative when already past it. */
export function distanceToLiquidation(price: DecLike, liqPrice: DecLike | null): Dec | null {
  if (liqPrice === null) return null;
  return dec(price).div(dec(liqPrice)).minus(1);
}

export interface ShadowQuoteForLoan {
  price: DecLike;
  bandLow: DecLike;
}

export interface LoanView {
  loanId: string;
  debtUsd: Dec;
  collateralUsdOracle: Dec;
  collateralUsdShadow: Dec;
  /** Health at the prices the market holds. */
  healthNow: Dec | null;
  /** Health with stock collateral at the shadow price. */
  healthShadow: Dec | null;
  /** Health with stock collateral at the lower band edge. */
  healthConservative: Dec | null;
  /** Per stock asset: liquidation price and distances. */
  assets: {
    asset: string;
    oraclePrice: Dec;
    shadowPrice: Dec | null;
    liquidationPrice: Dec | null;
    distanceOracle: Dec | null;
    distanceShadow: Dec | null;
    distanceConservative: Dec | null;
  }[];
}

/** Restate a loan at oracle, shadow and conservative (band-low) prices. */
export function viewLoan(
  loan: Loan,
  shadows: Readonly<Record<string, ShadowQuoteForLoan>>,
): LoanView {
  const shadowPrices: Record<string, DecLike> = {};
  const lowPrices: Record<string, DecLike> = {};
  for (const [k, v] of Object.entries(shadows)) {
    shadowPrices[k] = v.price;
    lowPrices[k] = v.bandLow;
  }
  const stocks = [...new Set(loan.collateral.filter((c) => c.isStock).map((c) => c.asset))];
  return {
    loanId: loan.id,
    debtUsd: debtValue(loan),
    collateralUsdOracle: collateralValue(loan),
    collateralUsdShadow: collateralValue(loan, shadowPrices),
    healthNow: health(loan),
    healthShadow: health(loan, shadowPrices),
    healthConservative: health(loan, lowPrices),
    assets: stocks.map((asset) => {
      const leg = loan.collateral.find((c) => c.asset === asset)!;
      const sh = shadows[asset];
      // Liquidation price with the other stocks at shadow: the price of this one that ends the loan.
      const lp = liquidationPrice(loan, asset, shadowPrices);
      return {
        asset,
        oraclePrice: dec(leg.oraclePrice),
        shadowPrice: sh ? dec(sh.price) : null,
        liquidationPrice: lp,
        distanceOracle: distanceToLiquidation(leg.oraclePrice, liquidationPrice(loan, asset)),
        distanceShadow: sh ? distanceToLiquidation(sh.price, lp) : null,
        distanceConservative: sh
          ? distanceToLiquidation(sh.bandLow, liquidationPrice(loan, asset, lowPrices))
          : null,
      };
    }),
  };
}

/** Risk colour, one meaning each. safe: H >= 1.15; watch: 1 <= H < 1.15; at-risk: H < 1. */
export type RiskLevel = "safe" | "watch" | "at-risk";
export const WATCH_HEALTH = new D("1.15");

export function riskLevel(h: DecLike | null): RiskLevel {
  if (h === null) return "safe";
  const x = dec(h);
  if (x.lt(1)) return "at-risk";
  if (x.lt(WATCH_HEALTH)) return "watch";
  return "safe";
}
