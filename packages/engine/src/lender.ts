import { D, dec, sum, ZERO, type Dec, type DecLike } from "./decimal";
import {
  borrowCapacity,
  health,
  viewLoan,
  WATCH_HEALTH,
  type Loan,
  type LoanView,
  type ShadowQuoteForLoan,
} from "./health";
import { concessionFromDepth } from "./cost";

/** Plain dollar debt, sum(amount x price), without borrow factors. */
export function loanDebtUsd(loan: Loan): Dec {
  return sum(loan.debt.map((d) => dec(d.amount).mul(dec(d.price))));
}

export interface RankedLoan {
  loan: Loan;
  view: LoanView;
  debtUsd: Dec;
}

/** Every loan restated at shadow prices, ranked by health at the shadow price (lowest first). */
export function rankLoans(
  loans: readonly Loan[],
  shadows: Readonly<Record<string, ShadowQuoteForLoan>>,
): RankedLoan[] {
  const rows = loans.map((loan) => ({
    loan,
    view: viewLoan(loan, shadows),
    debtUsd: loanDebtUsd(loan),
  }));
  const key = (r: RankedLoan): Dec => r.view.healthShadow ?? new D(Infinity);
  return rows.sort((a, b) => key(a).cmp(key(b)));
}

/** Debt of loans whose health at the conservative shadow price is below 1. */
export function debtAtRisk(ranked: readonly RankedLoan[]): { debtUsd: Dec; count: number } {
  const hit = ranked.filter(
    (r) => r.view.healthConservative !== null && r.view.healthConservative.lt(1),
  );
  return { debtUsd: sum(hit.map((r) => r.debtUsd)), count: hit.length };
}

/** Loans with health at shadow between 1 and 1.15. */
export function watchList(ranked: readonly RankedLoan[]): RankedLoan[] {
  return ranked.filter(
    (r) =>
      r.view.healthShadow !== null &&
      r.view.healthShadow.gte(1) &&
      r.view.healthShadow.lt(WATCH_HEALTH),
  );
}

export interface ScenarioResult {
  /** Gap applied to the frozen (oracle) price of every stock, e.g. -0.1. */
  gap: Dec;
  /** Debt of loans that become liquidatable. */
  liquidatableDebtUsd: Dec;
  liquidatableCount: number;
  /** Part of that debt not covered after selling all their stock collateral into current depth. */
  shortfallUsd: Dec;
  /** Per stock: collateral to sell, depth within 2%, depth cover (sell / depth) and the concession used. */
  assets: {
    asset: string;
    sellUsd: Dec;
    depth2pctUsd: Dec | null;
    depthCover: Dec | null;
    concession: Dec;
  }[];
}

/**
 * Shortfall by scenario. For a gap g, every stock is repriced to O x (1 + g). Loans with H < 1 are
 * liquidatable; all their stock collateral is sold. Per stock the concession follows the linear depth
 * model on the total sold; each loan's shortfall is max(0, debt - proceeds), proceeds being every leg's
 * value net of its concession.
 */
export function scenarioShortfall(
  loans: readonly Loan[],
  gap: DecLike,
  depth2pctUsd: Readonly<Record<string, DecLike | null>>,
): ScenarioResult {
  const g = dec(gap);
  const scenarioPrices = (loan: Loan): Record<string, Dec> => {
    const p: Record<string, Dec> = {};
    for (const c of loan.collateral) if (c.isStock) p[c.asset] = dec(c.oraclePrice).mul(g.plus(1));
    return p;
  };
  const hit = loans.filter((l) => {
    const h = health(l, scenarioPrices(l));
    return h !== null && h.lt(1);
  });
  const sell: Record<string, Dec> = {};
  for (const l of hit) {
    const p = scenarioPrices(l);
    for (const c of l.collateral)
      if (c.isStock) sell[c.asset] = (sell[c.asset] ?? ZERO).plus(dec(c.amount).mul(p[c.asset]!));
  }
  const conc: Record<string, Dec> = {};
  const assets = Object.entries(sell).map(([asset, s]) => {
    const depth = depth2pctUsd[asset];
    const c = concessionFromDepth(s, depth ?? null);
    conc[asset] = c;
    const dd = depth === undefined || depth === null ? null : dec(depth);
    return {
      asset,
      sellUsd: s,
      depth2pctUsd: dd,
      depthCover: dd && dd.gt(0) ? s.div(dd) : null,
      concession: c,
    };
  });
  let shortfall = ZERO;
  for (const l of hit) {
    const p = scenarioPrices(l);
    const proceeds = sum(
      l.collateral.map((c) => {
        const v = dec(c.amount).mul(c.isStock ? p[c.asset]! : dec(c.oraclePrice));
        return c.isStock ? v.mul(new D(1).minus(conc[c.asset] ?? ZERO)) : v;
      }),
    );
    shortfall = shortfall.plus(D.max(ZERO, loanDebtUsd(l).minus(proceeds)));
  }
  return {
    gap: g,
    liquidatableDebtUsd: sum(hit.map(loanDebtUsd)),
    liquidatableCount: hit.length,
    shortfallUsd: shortfall,
    assets,
  };
}

export const DEFAULT_SCENARIOS = ["-0.05", "-0.10", "-0.20"] as const;

/** Share of market debt held by the five largest borrowers (by owner wallet). */
export function concentration(
  loans: readonly Loan[],
  top = 5,
): { share: Dec; topOwners: { owner: string; debtUsd: Dec }[] } {
  const byOwner = new Map<string, Dec>();
  for (const l of loans) byOwner.set(l.owner, (byOwner.get(l.owner) ?? ZERO).plus(loanDebtUsd(l)));
  const all = [...byOwner.entries()]
    .map(([owner, debtUsd]) => ({ owner, debtUsd }))
    .sort((a, b) => b.debtUsd.cmp(a.debtUsd));
  const total = sum(all.map((o) => o.debtUsd));
  const topOwners = all.slice(0, top);
  return { share: total.gt(0) ? sum(topOwners.map((o) => o.debtUsd)).div(total) : ZERO, topOwners };
}

/** A borrow or collateral withdrawal made during the freeze, with the loan as it stood right after. */
export interface FreezeAction {
  wallet: string;
  loanId: string;
  kind: "borrow" | "withdraw";
  atSec: number;
  /** USD drawn or collateral value withdrawn (at the oracle price). */
  amountUsd: DecLike;
  /** The loan right after the action. */
  loanAfter: Loan;
  /** Shadow price per stock at that minute. */
  shadowPrices: Readonly<Record<string, DecLike>>;
}

export interface StaleBorrowFlag {
  wallet: string;
  loanId: string;
  kind: "borrow" | "withdraw";
  atSec: number;
  amountUsd: Dec;
  /** Dollars that the shadow price would not have allowed. */
  excessUsd: Dec;
}

/**
 * Stale-price borrowing: an action passes at the frozen price when debt <= borrow capacity at oracle
 * prices; it is flagged when it would fail at the shadow price. excess = min(amount, debt - capacity at shadow).
 */
export function stalePriceBorrowing(actions: readonly FreezeAction[]): {
  flags: StaleBorrowFlag[];
  totalUsd: Dec;
  byWallet: { wallet: string; excessUsd: Dec }[];
} {
  const flags: StaleBorrowFlag[] = [];
  for (const a of actions) {
    const debt = sum(
      a.loanAfter.debt.map((d) =>
        dec(d.amount)
          .mul(dec(d.price))
          .mul(dec(d.borrowFactor ?? 1)),
      ),
    );
    const capOracle = borrowCapacity(a.loanAfter);
    const capShadow = borrowCapacity(a.loanAfter, a.shadowPrices);
    if (debt.lte(capOracle) && debt.gt(capShadow)) {
      const amt = dec(a.amountUsd);
      flags.push({
        wallet: a.wallet,
        loanId: a.loanId,
        kind: a.kind,
        atSec: a.atSec,
        amountUsd: amt,
        excessUsd: D.min(amt, debt.minus(capShadow)),
      });
    }
  }
  const w = new Map<string, Dec>();
  for (const f of flags) w.set(f.wallet, (w.get(f.wallet) ?? ZERO).plus(f.excessUsd));
  return {
    flags,
    totalUsd: sum(flags.map((f) => f.excessUsd)),
    byWallet: [...w.entries()]
      .map(([wallet, excessUsd]) => ({ wallet, excessUsd }))
      .sort((a, b) => b.excessUsd.cmp(a.excessUsd)),
  };
}

/** Totals check: the sum of loans matches the market's reported borrow total within a tolerance (1%). */
export function reconcileTotal(
  sumOfLoans: DecLike,
  reported: DecLike,
  tolerance: DecLike = "0.01",
): { diff: Dec; ok: boolean } {
  const r = dec(reported);
  if (r.lte(0)) return { diff: new D(NaN), ok: false };
  const diff = dec(sumOfLoans).div(r).minus(1);
  return { diff, ok: diff.abs().lte(dec(tolerance)) };
}

export interface MarketStress {
  totalDebtUsd: Dec;
  debtAtRisk: { debtUsd: Dec; count: number };
  watchList: RankedLoan[];
  ranked: RankedLoan[];
  scenarios: ScenarioResult[];
  concentration: { share: Dec; topOwners: { owner: string; debtUsd: Dec }[] };
}

/** Every lender measure for one market. */
export function marketStress(
  loans: readonly Loan[],
  shadows: Readonly<Record<string, ShadowQuoteForLoan>>,
  depth2pctUsd: Readonly<Record<string, DecLike | null>>,
  scenarios: readonly DecLike[] = DEFAULT_SCENARIOS,
): MarketStress {
  const ranked = rankLoans(loans, shadows);
  return {
    totalDebtUsd: sum(loans.map(loanDebtUsd)),
    debtAtRisk: debtAtRisk(ranked),
    watchList: watchList(ranked),
    ranked,
    scenarios: scenarios.map((g) => scenarioShortfall(loans, g, depth2pctUsd)),
    concentration: concentration(loans),
  };
}
