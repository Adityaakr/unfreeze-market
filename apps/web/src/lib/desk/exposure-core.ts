/**
 * Loan exposure per collateral stock, from the recorder's latest loan snapshot (Kamino obligations
 * and Jupiter Lend vault positions). Pure: no aliases, no server imports, so
 * scripts/demo-exposure.mts can run it under `node --experimental-strip-types`.
 *
 * Health now = liquidation borrow limit / borrow-factor-adjusted debt (what each protocol reports).
 * Health at shadow restates every stock leg at its shadow price: the leg's share of the limit is
 * scaled by shadow / oracle (= 1 + gap). Non-stock legs keep their value.
 *   H_shadow = H_now × Σ_i w_i (1 + gap_i),  w_i = leg value_i / collateral value
 * Exact for single-collateral loans (most of them); for mixed loans it assumes the legs share one
 * liquidation threshold, which the drawer says.
 */

export interface LoanLeg {
  asset?: string;
  symbol: string;
  market_value_usd?: string;
  valueUsd?: string;
}

export interface LoanRow {
  protocol: "kamino" | "jupiter";
  market: string;
  minute: string;
  collateral: LoanLeg[];
  debt_value_usd: string;
  bf_adjusted_debt_usd: string | null;
  liquidation_borrow_usd: string | null;
  deposited_value_usd: string;
}

export interface AssetExposure {
  asset: string;
  loans: number;
  /** Debt of loans that hold this stock, USD (a mixed loan counts in each of its stocks). */
  debtUsd: number;
  /** Value of this stock posted as collateral, USD at the oracle. */
  collateralUsd: number;
  /** Loans with health at shadow below 1.15 but at least 1. */
  watch: number;
  /** Loans with health at shadow below 1. */
  atRisk: number;
  /** Debt of the watch + at-risk loans, USD. */
  debtAtRiskUsd: number;
  byProtocol: { kamino: number; jupiter: number };
}

export interface ExposureSummary {
  asOf: string | null;
  loans: number;
  debtUsd: number;
  assets: Record<string, AssetExposure>;
}

const n = (s: string | null | undefined) => {
  const v = s === null || s === undefined ? NaN : Number(s);
  return Number.isFinite(v) ? v : NaN;
};

/** "TSLAx" → "TSLA"; FWDI and GLXY are already tickers. */
export function legAsset(leg: LoanLeg, known: Set<string>): string | null {
  if (leg.asset && known.has(leg.asset)) return leg.asset;
  const s = leg.symbol.toUpperCase();
  if (known.has(s)) return s;
  if (s.endsWith("X") && known.has(s.slice(0, -1))) return s.slice(0, -1);
  return null;
}

export function computeExposure(
  loans: LoanRow[],
  gaps: Record<string, number | null>,
): ExposureSummary {
  const known = new Set(Object.keys(gaps));
  const assets: Record<string, AssetExposure> = {};
  let asOf: string | null = null;
  let total = 0;
  let debtTotal = 0;
  for (const l of loans) {
    const debt = n(l.bf_adjusted_debt_usd ?? l.debt_value_usd);
    const liq = n(l.liquidation_borrow_usd);
    if (!(debt > 0)) continue;
    const legs = l.collateral.map((c) => ({
      asset: legAsset(c, known),
      value: n(c.market_value_usd ?? c.valueUsd),
    }));
    const stocks = [...new Set(legs.map((x) => x.asset).filter((a): a is string => a !== null))];
    if (stocks.length === 0) continue;
    if (!asOf || l.minute > asOf) asOf = l.minute;
    total += 1;
    debtTotal += n(l.debt_value_usd) || 0;
    const value = legs.reduce((s, x) => s + (x.value > 0 ? x.value : 0), 0);
    const scale =
      value > 0
        ? legs.reduce(
            (s, x) => s + (x.value > 0 ? x.value : 0) * (1 + (x.asset ? (gaps[x.asset] ?? 0) : 0)),
            0,
          ) / value
        : 1;
    const hShadow = liq > 0 ? (liq / debt) * scale : NaN;
    for (const a of stocks) {
      const e = (assets[a] ??= {
        asset: a,
        loans: 0,
        debtUsd: 0,
        collateralUsd: 0,
        watch: 0,
        atRisk: 0,
        debtAtRiskUsd: 0,
        byProtocol: { kamino: 0, jupiter: 0 },
      });
      e.loans += 1;
      e.byProtocol[l.protocol] += 1;
      e.debtUsd += n(l.debt_value_usd) || 0;
      e.collateralUsd += legs
        .filter((x) => x.asset === a)
        .reduce((s, x) => s + (x.value > 0 ? x.value : 0), 0);
      if (Number.isFinite(hShadow) && hShadow < 1.15) {
        if (hShadow < 1) e.atRisk += 1;
        else e.watch += 1;
        e.debtAtRiskUsd += n(l.debt_value_usd) || 0;
      }
    }
  }
  return { asOf, loans: total, debtUsd: debtTotal, assets };
}
