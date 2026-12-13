// Track record: scoring a forecast of the first oracle print after a weekend freeze, and the
// weekend-safe LTV that follows from its band. Pure functions on plain numbers: every input is a
// ratio (a price over the frozen oracle price, an LTV, a log error), never a dollar amount, so the
// money rule (decimal.js) does not apply here. No imports, so research scripts can load this file
// with plain Node. Method: docs/track-record.md.

/** Log error of a forecast: ln(actual / forecast). Positive when the print came in above it. */
export function logError(forecast: number, actual: number): number {
  if (!(forecast > 0) || !(actual > 0)) throw new Error("logError: prices must be positive");
  return Math.log(actual / forecast);
}

/** Ascending copy. */
export function sortedAsc(xs: readonly number[]): number[] {
  return [...xs].sort((a, b) => a - b);
}

/** Quantile of an ascending sample, linear interpolation between order statistics (type 7). */
export function quantileOf(sorted: readonly number[], p: number): number {
  const n = sorted.length;
  if (!n) throw new Error("quantileOf: empty sample");
  if (p <= 0) return sorted[0]!;
  if (p >= 1) return sorted[n - 1]!;
  const h = (n - 1) * p;
  const lo = Math.floor(h);
  const hi = Math.min(n - 1, lo + 1);
  return sorted[lo]! + (h - lo) * (sorted[hi]! - sorted[lo]!);
}

export function medianOf(xs: readonly number[]): number | null {
  return xs.length ? quantileOf(sortedAsc(xs), 0.5) : null;
}

/**
 * CRPS of an ensemble (equally weighted members) against the outcome y:
 * E|X - y| - E|X - X'| / 2, computed in O(n log n) from the sorted members.
 * A point forecast (one member) scores |x - y|, so points and distributions share one scale.
 */
export function crpsEnsemble(members: readonly number[], y: number): number {
  const n = members.length;
  if (!n) throw new Error("crpsEnsemble: no members");
  const s = sortedAsc(members);
  let absToY = 0;
  for (const x of s) absToY += Math.abs(x - y);
  // sum_{i<j} (x_j - x_i) = sum_i x_i (2i - n + 1) over the sorted sample (0-based i)
  let pairSum = 0;
  for (let i = 0; i < n; i++) pairSum += s[i]! * (2 * i - n + 1);
  // E|X - X'| over ordered pairs with replacement = 2 * pairSum / n^2
  return absToY / n - pairSum / (n * n);
}

/** Pinball (quantile) loss of the level-p quantile forecast q at outcome y. */
export function pinballLoss(q: number, p: number, y: number): number {
  return y >= q ? p * (y - q) : (1 - p) * (q - y);
}

/** Share of rows where the challenger's |error| is strictly below the baseline's. */
export function beatRate(
  challenger: readonly number[],
  baseline: readonly number[],
): number | null {
  if (challenger.length !== baseline.length) throw new Error("beatRate: length mismatch");
  if (!challenger.length) return null;
  let wins = 0;
  for (let i = 0; i < challenger.length; i++)
    if (Math.abs(challenger[i]!) < Math.abs(baseline[i]!)) wins++;
  return wins / challenger.length;
}

export interface Band {
  lo: number;
  hi: number;
}

/**
 * Central band of a forecast from an error sample: forecast * exp(sigma * z_p) at p = (1 - level)/2
 * and 1 - p, where `zSorted` is the ascending sample of standardized errors ln(actual/forecast)/sigma
 * from earlier weekends only (never the one being scored).
 */
export function bandFromErrors(
  forecast: number,
  sigma: number,
  zSorted: readonly number[],
  level = 0.95,
): Band {
  const p = (1 - level) / 2;
  return {
    lo: forecast * Math.exp(sigma * quantileOf(zSorted, p)),
    hi: forecast * Math.exp(sigma * quantileOf(zSorted, 1 - p)),
  };
}

export function inBand(band: Band, y: number): boolean {
  return y >= band.lo && y <= band.hi;
}

/** Pass bar from the brief: shadow beats the Friday close on at least 80% of stock-weekends, and
 * the 95% band covers between 90% and 97% of prints. */
export const PASS_BAR = { beatRateMin: 0.8, coverageMin: 0.9, coverageMax: 0.97 } as const;

export interface PassVerdict {
  beatRate: number | null;
  coverage: number | null;
  beatPass: boolean | null;
  coveragePass: boolean | null;
  pass: boolean | null;
}

export function passVerdict(beat: number | null, coverage: number | null): PassVerdict {
  const beatPass = beat === null ? null : beat >= PASS_BAR.beatRateMin;
  const coveragePass =
    coverage === null ? null : coverage >= PASS_BAR.coverageMin && coverage <= PASS_BAR.coverageMax;
  return {
    beatRate: beat,
    coverage,
    beatPass,
    coveragePass,
    pass: beatPass === null || coveragePass === null ? null : beatPass && coveragePass,
  };
}

/**
 * Collateral value factor when one stock leg moves by `ratio` (print / frozen) and the rest of the
 * collateral holds: 1 - share + share * ratio. `share` is that stock's part of collateral value at
 * the frozen price, in [0, 1].
 */
export function collateralFactor(share: number, ratio: number): number {
  const s = Math.min(1, Math.max(0, share));
  return 1 - s + s * ratio;
}

/**
 * Weekend-safe LTV: the highest LTV at the frozen price that stays at or under the liquidation LTV
 * if the stock reopens at the band's lower edge (`bandLowRatio` = band low / frozen price).
 * liqLtv * (1 - s + s * min(1, bandLowRatio)). A band above the frozen price gives back the
 * liquidation LTV itself: the cap never loosens the market's own limit.
 */
export function weekendSafeLtv(liqLtv: number, bandLowRatio: number, share = 1): number {
  return liqLtv * collateralFactor(share, Math.min(1, bandLowRatio));
}

/** LTV once the stock leg reprices from the frozen price to the print. */
export function ltvAtPrint(ltv: number, ratio: number, share = 1): number {
  return ltv / collateralFactor(share, ratio);
}

export interface LoanAtPrint {
  ltvAtPrint: number;
  liquidatable: boolean;
  /** Debt not covered by collateral at the print, as a fraction of the debt: max(0, 1 - 1/LTV'). */
  shortfallShare: number;
}

/** One loan restated at the print: liquidatable above its liquidation LTV, bad debt above 1. */
export function loanAtPrint(ltv: number, liqLtv: number, ratio: number, share = 1): LoanAtPrint {
  const l = ltvAtPrint(ltv, ratio, share);
  return { ltvAtPrint: l, liquidatable: l > liqLtv, shortfallShare: l > 1 ? 1 - 1 / l : 0 };
}
