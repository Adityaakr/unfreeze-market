import { D, dec, type Dec, type DecLike } from "./decimal";
import { health, type Loan } from "./health";
import { ecdf, fitStudentT, stdev, studentTFitCdf, type StudentTFit } from "./stats";

/**
 * Standardised error of the shadow price against the reference price at a checkpoint:
 *   z = ln(R / S) / sigma
 * R: reference price at the checkpoint; S: shadow price t hours before it; sigma: the stock's own
 * Friday-close to Monday-open log-return volatility, so errors from different stocks can be pooled.
 */
export function standardizedError(reference: DecLike, shadow: DecLike, sigma: number): number {
  if (!(sigma > 0)) throw new Error("sigma must be positive");
  return dec(reference).div(dec(shadow)).ln().toNumber() / sigma;
}

/** sigma: sample standard deviation of ln(Monday open / Friday close) over past weekends. */
export function weekendVolatility(
  gaps: readonly { fridayClose: DecLike; mondayOpen: DecLike }[],
): number {
  return stdev(gaps.map((g) => dec(g.mondayOpen).div(dec(g.fridayClose)).ln().toNumber()));
}

/** Buckets of hours to the checkpoint: [0,2), [2,6), [6,12), [12,24), [24,48), [48,inf). */
export const HOUR_BUCKETS: readonly number[] = [0, 2, 6, 12, 24, 48];

export function bucketFor(hoursToCheckpoint: number): number {
  let b = 0;
  for (let i = 0; i < HOUR_BUCKETS.length; i++) if (hoursToCheckpoint >= HOUR_BUCKETS[i]!) b = i;
  return b;
}

export function bucketLabel(b: number): string {
  const lo = HOUR_BUCKETS[b]!;
  const hi = HOUR_BUCKETS[b + 1];
  return hi === undefined ? `${lo}h+` : `${lo}-${hi}h`;
}

export interface ErrorObservation {
  hoursToCheckpoint: number;
  z: number;
  /** Optional tags for reporting. */
  asset?: string;
  weekend?: string;
}

/** F: empirical distributions of z, one per hours bucket, each sorted ascending. */
export interface ErrorDistribution {
  buckets: number[][];
}

export function buildErrorDistribution(obs: readonly ErrorObservation[]): ErrorDistribution {
  const buckets: number[][] = HOUR_BUCKETS.map(() => []);
  for (const o of obs) if (Number.isFinite(o.z)) buckets[bucketFor(o.hoursToCheckpoint)]!.push(o.z);
  for (const b of buckets) b.sort((a, c) => a - c);
  return { buckets };
}

/** Under this many observations a probability is marked low sample. */
export const LOW_SAMPLE = 100;
/** Hours from Friday 16:00 to Monday 09:30 ET: the horizon sigma is measured over. */
export const WEEKEND_HOURS = 65.5;

/**
 * Prior used when a bucket has too few observations to fit: Student-t with nu = 4 and variance
 * min(1, max(0.05, h / 65.5)), so the remaining uncertainty shrinks with the hours left.
 */
export function priorFit(hoursToCheckpoint: number): StudentTFit {
  const nu = 4;
  const variance = Math.min(1, Math.max(0.05, hoursToCheckpoint / WEEKEND_HOURS));
  return { nu, loc: 0, scale: Math.sqrt((variance * (nu - 2)) / nu), n: 0 };
}

export interface ProbabilityResult {
  /** The probability shown: empirical when the bucket has data, else the Student-t prior. */
  probability: number;
  /** Observations behind it. */
  sampleSize: number;
  lowSample: boolean;
  method: "empirical" | "student-t-prior";
  /** Student-t fit (or prior) evaluated at the same point, shown beside the empirical value. */
  studentT: number;
  bucket: string;
  /** The standardised move that ends the loan; null when no move can. */
  zStar: number | null;
}

/** Probability that the standardised error lands at or below z*, with sample size and t fit. */
export function probabilityBelow(
  zStar: number,
  hoursToCheckpoint: number,
  dist: ErrorDistribution,
): ProbabilityResult {
  const b = bucketFor(hoursToCheckpoint);
  const sample = dist.buckets[b] ?? [];
  const n = sample.length;
  const fit = n >= 8 ? fitStudentT(sample) : priorFit(hoursToCheckpoint);
  const t = studentTFitCdf(fit, zStar);
  const emp = n > 0 ? ecdf(sample, zStar) : NaN;
  return {
    probability: n > 0 ? emp : t,
    sampleSize: n,
    lowSample: n < LOW_SAMPLE,
    method: n > 0 ? "empirical" : "student-t-prior",
    studentT: t,
    bucket: bucketLabel(b),
    zStar,
  };
}

/**
 * z*: the common standardised move at which the loan's health reaches 1, with every stock leg repriced
 * to S_j x exp(z x sigma_j). This treats the stocks in one loan as moving together (comonotone).
 * Returns -Infinity when no fall can liquidate it and +Infinity when it is liquidatable at any price.
 */
export function liquidationZ(
  loan: Loan,
  shadowPrices: Readonly<Record<string, DecLike>>,
  sigmas: Readonly<Record<string, number>>,
): number {
  const stocks = [...new Set(loan.collateral.filter((c) => c.isStock).map((c) => c.asset))];
  const hAt = (z: number): Dec | null => {
    const prices: Record<string, Dec> = {};
    for (const s of stocks) {
      const sh = shadowPrices[s];
      const sig = sigmas[s];
      if (sh === undefined || sig === undefined)
        throw new Error(`missing shadow price or sigma for ${s}`);
      prices[s] = dec(sh).mul(new D(z * sig).exp());
    }
    return health(loan, prices);
  };
  const LO = -40;
  const HI = 40;
  const hLo = hAt(LO);
  if (hLo === null || hLo.gte(1)) return -Infinity; // no debt, or safe even after a total collapse
  const hHi = hAt(HI);
  if (hHi !== null && hHi.lt(1)) return Infinity;
  let lo = LO;
  let hi = HI;
  for (let i = 0; i < 100 && hi - lo > 1e-9; i++) {
    const mid = (lo + hi) / 2;
    const h = hAt(mid);
    if (h !== null && h.lt(1)) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export interface CheckpointProbabilities {
  t1: ProbabilityResult;
  /** Probability of liquidation by T2: at least the T1 value. */
  t2: ProbabilityResult;
}

/**
 * Probability of liquidation at each checkpoint: P = F_bucket(z*). The T2 figure is "by T2", so it is
 * max(P_T1, P_T2) (a loan liquidated at T1 stays liquidated).
 */
export function liquidationProbabilities(
  loan: Loan,
  shadowPrices: Readonly<Record<string, DecLike>>,
  sigmas: Readonly<Record<string, number>>,
  dist: ErrorDistribution,
  hoursToT1: number,
  hoursToT2: number,
): CheckpointProbabilities {
  const z = liquidationZ(loan, shadowPrices, sigmas);
  const at = (h: number): ProbabilityResult => {
    if (z === -Infinity)
      return { ...probabilityBelow(-1e9, h, dist), probability: 0, studentT: 0, zStar: null };
    if (z === Infinity)
      return { ...probabilityBelow(1e9, h, dist), probability: 1, studentT: 1, zStar: null };
    return probabilityBelow(z, h, dist);
  };
  const t1 = at(Math.max(0, hoursToT1));
  const t2raw = at(Math.max(0, hoursToT2));
  const t2: ProbabilityResult = {
    ...t2raw,
    probability: Math.max(t1.probability, t2raw.probability),
    studentT: Math.max(t1.studentT, t2raw.studentT),
  };
  return { t1, t2 };
}

/** Calibration check: events given probability p should happen about p of the time. */
export function calibrationTable(
  forecasts: readonly { probability: number; happened: boolean }[],
  edges: readonly number[] = [0, 0.05, 0.1, 0.2, 0.4, 0.7, 1.0001],
): { from: number; to: number; n: number; meanForecast: number; observedRate: number }[] {
  const out = [];
  for (let i = 0; i + 1 < edges.length; i++) {
    const lo = edges[i]!;
    const hi = edges[i + 1]!;
    const inBin = forecasts.filter((f) => f.probability >= lo && f.probability < hi);
    const n = inBin.length;
    out.push({
      from: lo,
      to: Math.min(1, hi),
      n,
      meanForecast: n ? inBin.reduce((s, f) => s + f.probability, 0) / n : NaN,
      observedRate: n ? inBin.filter((f) => f.happened).length / n : NaN,
    });
  }
  return out;
}

/** Median absolute error of a set of price forecasts, in fraction of the reference. */
export function medianAbsError(pairs: readonly { forecast: DecLike; reference: DecLike }[]): {
  mae: number;
  n: number;
} {
  const errs = pairs
    .map((p) => dec(p.forecast).div(dec(p.reference)).minus(1).abs().toNumber())
    .sort((a, b) => a - b);
  const n = errs.length;
  if (n === 0) return { mae: NaN, n: 0 };
  const mid = Math.floor(n / 2);
  return { mae: n % 2 ? errs[mid]! : (errs[mid - 1]! + errs[mid]!) / 2, n };
}
