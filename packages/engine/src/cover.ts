import { D, dec, sum, ZERO, type Dec, type DecLike } from "./decimal";
import { bucketFor, priorFit, type ErrorDistribution } from "./probability";
import { fitStudentT, studentTGrid, type StudentTFit } from "./stats";

/** Cover terms. Strike and width are drops from the reference close, as fractions (0.1 = 10%). */
export interface CoverTerms {
  /** Insured exposure, USD. */
  notionalUsd: DecLike;
  strike: DecLike;
  width: DecLike;
}

/** Drop of the settlement price below the reference close: d = max(0, 1 - settlement / reference). */
export function dropFraction(referenceClose: DecLike, settlement: DecLike): Dec {
  return D.max(ZERO, new D(1).minus(dec(settlement).div(dec(referenceClose))));
}

/**
 * Payout of a put spread on the gap: N x min(max(d - K, 0), W). Zero above the strike, linear across
 * the width, capped at N x W (the maximum payout the pool must hold).
 */
export function coverPayout(terms: CoverTerms, referenceClose: DecLike, settlement: DecLike): Dec {
  return payoutForDrop(terms, dropFraction(referenceClose, settlement));
}

export function payoutForDrop(terms: CoverTerms, drop: DecLike): Dec {
  const x = D.min(D.max(dec(drop).minus(dec(terms.strike)), ZERO), dec(terms.width));
  return dec(terms.notionalUsd).mul(x);
}

export function maxPayout(terms: CoverTerms): Dec {
  return dec(terms.notionalUsd).mul(dec(terms.width));
}

/** A historical weekend: Friday close and Monday open of the stock. */
export interface WeekendGap {
  /** Friday (last trading day) date, YYYY-MM-DD. */
  date: string;
  fridayClose: DecLike;
  mondayOpen: DecLike;
}

/** Log return ln(Monday open / Friday close). */
export function gapReturn(g: WeekendGap): number {
  return dec(g.mondayOpen).div(dec(g.fridayClose)).ln().toNumber();
}

/** The n largest weekend drops on record (most negative returns first). */
export function largestGaps(
  gaps: readonly WeekendGap[],
  n = 3,
): { date: string; return: number }[] {
  return gaps
    .map((g) => ({ date: g.date, return: gapReturn(g) }))
    .sort((a, b) => a.return - b.return)
    .slice(0, n);
}

export interface PayoutStats {
  /** Expected payout E[P], USD. */
  expectedPayout: Dec;
  /** Probability of any payout, P(d > K). */
  probabilityOfPayout: number;
  /** Stress term: mean payout over the worst 5% of scenarios, USD. */
  stressPayout: Dec;
  /** Scenarios behind the numbers. */
  n: number;
}

/** E[payout], P(payout > 0) and the worst-5% mean over a set of log-return scenarios. */
export function payoutStats(
  terms: CoverTerms,
  logReturns: readonly number[],
  tail = 0.05,
): PayoutStats {
  const n = logReturns.length;
  if (n === 0) throw new Error("no scenarios");
  const sorted = [...logReturns].sort((a, b) => a - b);
  const pays = sorted.map((r) => payoutForDrop(terms, D.max(ZERO, new D(1).minus(new D(r).exp()))));
  const k = Math.max(1, Math.ceil(n * tail));
  return {
    expectedPayout: sum(pays).div(n),
    probabilityOfPayout: pays.filter((p) => p.gt(0)).length / n,
    stressPayout: sum(pays.slice(0, k)).div(k),
    n,
  };
}

/** Load lambda(u) = lambda0 x (1 + u)^2, u the pool utilisation in [0, 1]. lambda0 defaults to 0.25. */
export function loadFactor(utilisation: number, lambda0: DecLike = "0.25"): Dec {
  const u = Math.min(1, Math.max(0, utilisation));
  return dec(lambda0).mul(new D(1 + u).pow(2));
}

export interface PoolState {
  /** Pool capital, USD. */
  capitalUsd: DecLike;
  /** Sum of maximum payouts of live policies, USD. */
  exposureUsd: DecLike;
  /** Per-stock cap on maximum payouts, USD, and current exposure in that stock. */
  stockCapUsd: DecLike;
  stockExposureUsd: DecLike;
}

/** Utilisation after adding a policy: (exposure + max payout) / capital. */
export function utilisationAfter(pool: PoolState, terms: CoverTerms): number {
  const cap = dec(pool.capitalUsd);
  if (cap.lte(0)) return 1;
  return dec(pool.exposureUsd).plus(maxPayout(terms)).div(cap).toNumber();
}

/** Capacity rules the program enforces: fully collateralised in total and per stock. */
export function capacityCheck(
  pool: PoolState,
  terms: CoverTerms,
): { ok: boolean; reason?: string } {
  const m = maxPayout(terms);
  if (dec(pool.exposureUsd).plus(m).gt(dec(pool.capitalUsd)))
    return { ok: false, reason: "pool capital would not cover every maximum payout" };
  if (dec(pool.stockExposureUsd).plus(m).gt(dec(pool.stockCapUsd)))
    return { ok: false, reason: "stock exposure cap reached" };
  return { ok: true };
}

export interface CoverPrice {
  mode: "unconditional" | "conditional";
  /** Fair value: the larger of the empirical and the Student-t expected payout. */
  fairUsd: Dec;
  /** Stress term: the larger of the empirical and Student-t worst-5% mean payout. */
  stressUsd: Dec;
  lambda: Dec;
  /** Premium = fair + lambda x stress, rounded up to the cent. */
  premiumUsd: Dec;
  probabilityOfPayout: number;
  empirical: PayoutStats;
  studentT: PayoutStats;
  tFit: StudentTFit;
  maxPayoutUsd: Dec;
  utilisation: number;
}

function finish(
  mode: CoverPrice["mode"],
  terms: CoverTerms,
  emp: PayoutStats,
  tStats: PayoutStats,
  fit: StudentTFit,
  utilisation: number,
  lambda0: DecLike,
): CoverPrice {
  const fair = D.max(emp.expectedPayout, tStats.expectedPayout);
  const stress = D.max(emp.stressPayout, tStats.stressPayout);
  const lambda = loadFactor(utilisation, lambda0);
  return {
    mode,
    fairUsd: fair,
    stressUsd: stress,
    lambda,
    premiumUsd: fair.plus(lambda.mul(stress)).toDecimalPlaces(2, D.ROUND_UP),
    probabilityOfPayout: emp.probabilityOfPayout,
    empirical: emp,
    studentT: tStats,
    tFit: fit,
    maxPayoutUsd: maxPayout(terms),
    utilisation,
  };
}

/**
 * Before the freeze: price from the stock's history of Friday-close to Monday-open log returns,
 * with a Student-t fit on the same returns as a tail check.
 */
export function priceCoverUnconditional(
  terms: CoverTerms,
  history: readonly WeekendGap[],
  opts: { utilisation?: number; lambda0?: DecLike } = {},
): CoverPrice {
  const rs = history.map(gapReturn);
  const emp = payoutStats(terms, rs);
  const fit = fitStudentT(rs);
  const tStats = payoutStats(terms, studentTGrid(fit));
  return finish(
    "unconditional",
    terms,
    emp,
    tStats,
    fit,
    opts.utilisation ?? 0,
    opts.lambda0 ?? "0.25",
  );
}

/**
 * During the weekend: settlement scenarios conditional on the live shadow price,
 *   R = S x exp(z x sigma), z drawn from the simulator's error distribution for the hours left,
 * and the drop is measured against the reference close O. Cover already in the money prices near its
 * intrinsic value because every scenario starts from S.
 */
export function priceCoverConditional(
  terms: CoverTerms,
  input: {
    referenceClose: DecLike;
    shadowPrice: DecLike;
    sigma: number;
    hoursToSettlement: number;
    dist: ErrorDistribution;
    utilisation?: number;
    lambda0?: DecLike;
  },
): CoverPrice {
  const base = dec(input.shadowPrice).div(dec(input.referenceClose)).ln().toNumber();
  const zs = input.dist.buckets[bucketFor(input.hoursToSettlement)] ?? [];
  const fit = zs.length >= 8 ? fitStudentT(zs) : priorFit(input.hoursToSettlement);
  const tGrid = studentTGrid(fit);
  const tStats = payoutStats(
    terms,
    tGrid.map((z) => base + z * input.sigma),
  );
  const emp =
    zs.length > 0
      ? payoutStats(
          terms,
          zs.map((z) => base + z * input.sigma),
        )
      : tStats;
  return finish(
    "conditional",
    terms,
    emp,
    tStats,
    fit,
    input.utilisation ?? 0,
    input.lambda0 ?? "0.25",
  );
}

/** Units for the signed quote: USDC has 6 decimals; strike and width in basis points. */
export const USDC_DECIMALS = 6;

export interface QuotePayload {
  /** Stock symbol, e.g. "NVDA". */
  stock: string;
  /** Series id the policy joins (freeze start, Unix seconds, is used when no other id exists). */
  series: string;
  strikeBps: number;
  widthBps: number;
  /** USDC base units (6 decimals), as decimal strings so u64 values survive JSON. */
  notional: string;
  premium: string;
  maxPayout: string;
  /** Unix seconds after which the quote is void. */
  expiry: number;
  /** Unique per quote. */
  nonce: string;
}

const toBaseUnits = (usd: Dec): string =>
  usd.mul(new D(10).pow(USDC_DECIMALS)).toDecimalPlaces(0, D.ROUND_UP).toFixed(0);

/** Build the quote the server signs and the program verifies. Strike and width are rounded to whole bps. */
export function buildQuotePayload(args: {
  stock: string;
  series: string;
  terms: CoverTerms;
  premiumUsd: DecLike;
  nowSec: number;
  ttlSec?: number;
  nonce: string;
}): QuotePayload {
  const bps = (f: DecLike): number =>
    dec(f).mul(10_000).toDecimalPlaces(0, D.ROUND_HALF_UP).toNumber();
  return {
    stock: args.stock,
    series: args.series,
    strikeBps: bps(args.terms.strike),
    widthBps: bps(args.terms.width),
    notional: dec(args.terms.notionalUsd)
      .mul(new D(10).pow(USDC_DECIMALS))
      .toDecimalPlaces(0, D.ROUND_DOWN)
      .toFixed(0),
    premium: toBaseUnits(dec(args.premiumUsd)),
    maxPayout: maxPayout(args.terms)
      .mul(new D(10).pow(USDC_DECIMALS))
      .toDecimalPlaces(0, D.ROUND_DOWN)
      .toFixed(0),
    expiry: args.nowSec + (args.ttlSec ?? 60),
    nonce: args.nonce,
  };
}

/** Canonical JSON (sorted keys) of a quote: the exact bytes to sign when no binary layout is agreed. */
export function canonicalQuoteJson(q: QuotePayload): string {
  const keys = Object.keys(q).sort() as (keyof QuotePayload)[];
  return `{${keys.map((k) => `${JSON.stringify(k)}:${JSON.stringify(q[k])}`).join(",")}}`;
}
