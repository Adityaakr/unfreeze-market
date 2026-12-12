/**
 * Statistics on plain numbers. Probabilities, z-scores and volatilities are dimensionless and use
 * floats; every dollar amount in the engine stays in Decimal.
 */

export function mean(xs: readonly number[]): number {
  if (xs.length === 0) return NaN;
  let s = 0;
  for (const x of xs) s += x;
  return s / xs.length;
}

/** Sample standard deviation (n - 1). NaN under two observations. */
export function stdev(xs: readonly number[]): number {
  if (xs.length < 2) return NaN;
  const m = mean(xs);
  let s = 0;
  for (const x of xs) s += (x - m) ** 2;
  return Math.sqrt(s / (xs.length - 1));
}

/** Sample excess kurtosis (population moments). NaN under four observations. */
export function excessKurtosis(xs: readonly number[]): number {
  if (xs.length < 4) return NaN;
  const m = mean(xs);
  let m2 = 0;
  let m4 = 0;
  for (const x of xs) {
    const d = x - m;
    m2 += d * d;
    m4 += d ** 4;
  }
  m2 /= xs.length;
  m4 /= xs.length;
  return m2 === 0 ? NaN : m4 / (m2 * m2) - 3;
}

/** Linear-interpolated quantile (type 7, as numpy's default) of unsorted data; q in [0, 1]. */
export function quantile(xs: readonly number[], q: number): number {
  if (xs.length === 0) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * Math.min(1, Math.max(0, q));
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
}

export function median(xs: readonly number[]): number {
  return quantile(xs, 0.5);
}

/** Empirical CDF: share of observations at or below x. */
export function ecdf(sorted: readonly number[], x: number): number {
  if (sorted.length === 0) return NaN;
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]! <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo / sorted.length;
}

// Lanczos approximation (g = 7, n = 9).
const LANCZOS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
  -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
  1.5056327351493116e-7,
];

export function logGamma(x: number): number {
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - logGamma(1 - x);
  x -= 1;
  let a = LANCZOS[0]!;
  const t = x + 7.5;
  for (let i = 1; i < 9; i++) a += LANCZOS[i]! / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

/** Continued fraction for the incomplete beta function (Numerical Recipes betacf). */
function betacf(a: number, b: number, x: number): number {
  const MAXIT = 300;
  const EPS = 3e-14;
  const FPMIN = 1e-300;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAXIT; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

/** Regularized incomplete beta I_x(a, b). */
export function regIncBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x),
  );
  if (x < (a + 1) / (a + b + 2)) return (bt * betacf(a, b, x)) / a;
  return 1 - (bt * betacf(b, a, 1 - x)) / b;
}

/** CDF of the standard Student-t with nu degrees of freedom. */
export function studentTCdf(t: number, nu: number): number {
  if (!Number.isFinite(t)) return t > 0 ? 1 : 0;
  const x = nu / (nu + t * t);
  const tail = 0.5 * regIncBeta(x, nu / 2, 0.5);
  return t > 0 ? 1 - tail : tail;
}

/** Density of the standard Student-t. */
export function studentTPdf(t: number, nu: number): number {
  return Math.exp(
    logGamma((nu + 1) / 2) -
      logGamma(nu / 2) -
      0.5 * Math.log(nu * Math.PI) -
      ((nu + 1) / 2) * Math.log(1 + (t * t) / nu),
  );
}

/** Inverse CDF of the standard Student-t by bisection (|t| up to 1e3). */
export function studentTQuantile(p: number, nu: number): number {
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  let lo = -1e3;
  let hi = 1e3;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (studentTCdf(mid, nu) < p) lo = mid;
    else hi = mid;
    if (hi - lo < 1e-12) break;
  }
  return (lo + hi) / 2;
}

/** Standard normal CDF (Abramowitz-Stegun 7.1.26 via erf, |error| < 1.5e-7). */
export function normalCdf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-x * x);
  return z >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

/** Location-scale Student-t: X = loc + scale * T_nu. */
export interface StudentTFit {
  nu: number;
  loc: number;
  scale: number;
  n: number;
}

export const T_NU_MIN = 2.5;
export const T_NU_MAX = 30;

/**
 * Method-of-moments Student-t fit. nu from excess kurtosis k (k = 6 / (nu - 4) => nu = 4 + 6 / k),
 * clamped to [2.5, 30]; with k <= 0 nu = 30 (close to normal). Scale matches the sample variance:
 * var = scale^2 * nu / (nu - 2).
 */
export function fitStudentT(xs: readonly number[]): StudentTFit {
  if (xs.length < 2) throw new Error("need at least two observations to fit a Student-t");
  const k = excessKurtosis(xs);
  let nu = Number.isFinite(k) && k > 0 ? 4 + 6 / k : T_NU_MAX;
  nu = Math.min(T_NU_MAX, Math.max(T_NU_MIN, nu));
  const sd = stdev(xs);
  return { nu, loc: mean(xs), scale: sd * Math.sqrt((nu - 2) / nu), n: xs.length };
}

export function studentTFitCdf(fit: StudentTFit, x: number): number {
  return studentTCdf((x - fit.loc) / fit.scale, fit.nu);
}

/** Deterministic quantile grid of a fitted t: m points at the (i + 0.5) / m quantiles. */
export function studentTGrid(fit: StudentTFit, m = 400): number[] {
  const out: number[] = [];
  for (let i = 0; i < m; i++)
    out.push(fit.loc + fit.scale * studentTQuantile((i + 0.5) / m, fit.nu));
  return out;
}
