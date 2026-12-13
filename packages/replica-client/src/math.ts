// The program's valuation, in bigint, so the client sizes actions exactly as the chain checks them.
import { BPS, PRICE_SCALE } from "./constants";
import type { Market, Obligation, PriceFeed } from "./codec";

export interface Limits {
  /** sum(value x LTV), USD x 1e8. */
  borrow: bigint;
  /** sum(value x liquidation threshold), USD x 1e8. */
  liquidation: bigint;
  /** Debt, USD x 1e8. */
  debt: bigint;
  /** Collateral value, USD x 1e8. */
  collateral: bigint;
}

export const valueE8 = (raw: bigint, decimals: number, price: bigint) =>
  (raw * price) / 10n ** BigInt(decimals);
export const debtE8 = (debt: bigint, quoteDecimals: number) =>
  (debt * PRICE_SCALE) / 10n ** BigInt(quoteDecimals);

/** Simple interest since the last accrual, rounded up (as the program does). */
export function accrued(debt: bigint, rateBps: number, dtSecs: bigint): bigint {
  if (debt === 0n || rateBps === 0 || dtSecs <= 0n) return 0n;
  const num = debt * BigInt(rateBps) * dtSecs;
  const den = BPS * 365n * 86_400n;
  return (num + den - 1n) / den;
}

export function debtNow(m: Market, o: Obligation, nowSecs: bigint): bigint {
  return o.debt + accrued(o.debt, m.borrowRateBps, nowSecs - o.lastAccrualTs);
}

/** Feeds by mint. `prices` override a feed (what-if pricing). */
export function limits(
  m: Market,
  o: Pick<Obligation, "deposits"> & { debt: bigint },
  feeds: Map<string, Pick<PriceFeed, "price">>,
  prices: Map<string, bigint> = new Map(),
): Limits {
  const out: Limits = {
    borrow: 0n,
    liquidation: 0n,
    debt: debtE8(o.debt, m.quoteDecimals),
    collateral: 0n,
  };
  for (const r of m.reserves) {
    const raw = o.deposits[r.slot] ?? 0n;
    if (raw === 0n) continue;
    const price = prices.get(r.mint) ?? feeds.get(r.mint)?.price;
    if (price === undefined) throw new Error(`no price for ${r.symbol}`);
    const v = valueE8(raw, r.decimals, price);
    out.collateral += v;
    out.borrow += (v * BigInt(r.ltvBps)) / BPS;
    out.liquidation += (v * BigInt(r.liqThresholdBps)) / BPS;
  }
  return out;
}

/** Health = liquidation limit / debt; null with no debt. */
export const health = (l: Limits): number | null =>
  l.debt === 0n ? null : Number((l.liquidation * 1_000_000n) / l.debt) / 1_000_000;

/** Debt (quote base units) to repay so health reaches `target` at the given limits. */
export function repayForHealth(l: Limits, target: number, quoteDecimals: number): bigint {
  const t = BigInt(Math.round(target * 1_000_000));
  const maxDebtE8 = (l.liquidation * 1_000_000n) / t;
  if (l.debt <= maxDebtE8) return 0n;
  return ((l.debt - maxDebtE8) * 10n ** BigInt(quoteDecimals) + PRICE_SCALE - 1n) / PRICE_SCALE;
}

/** Raw collateral of one reserve to add so health reaches `target`. */
export function addForHealth(
  l: Limits,
  target: number,
  r: { decimals: number; liqThresholdBps: number },
  price: bigint,
): bigint {
  const t = BigInt(Math.round(target * 1_000_000));
  const needE8 = (l.debt * t) / 1_000_000n - l.liquidation;
  if (needE8 <= 0n) return 0n;
  const perUnitE8 = (price * BigInt(r.liqThresholdBps)) / BPS;
  return (needE8 * 10n ** BigInt(r.decimals) + perUnitE8 - 1n) / perUnitE8;
}
