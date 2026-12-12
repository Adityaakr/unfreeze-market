// Small statistics toolkit used by the research scripts (floats are fine here: these are
// distribution estimates, not money math).

export function sum(xs: number[]): number {
  let s = 0;
  for (const x of xs) s += x;
  return s;
}

export function mean(xs: number[]): number {
  return xs.length ? sum(xs) / xs.length : NaN;
}

export function std(xs: number[]): number {
  if (xs.length < 2) return NaN;
  const m = mean(xs);
  return Math.sqrt(sum(xs.map((x) => (x - m) ** 2)) / (xs.length - 1));
}

export function sorted(xs: number[]): number[] {
  return [...xs].sort((a, b) => a - b);
}

/** Quantile with linear interpolation (type 7) on pre-sorted data. */
export function quantileSorted(s: number[], q: number): number {
  if (!s.length) return NaN;
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const a = s[lo] as number;
  const b = s[hi] as number;
  return a + (b - a) * (pos - lo);
}

export function quantile(xs: number[], q: number): number {
  return quantileSorted(sorted(xs), q);
}

export function median(xs: number[]): number {
  return quantile(xs, 0.5);
}

/** Empirical CDF value: share of observations <= x. */
export function ecdf(s: number[], x: number): number {
  let lo = 0;
  let hi = s.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((s[mid] as number) <= x) lo = mid + 1;
    else hi = mid;
  }
  return s.length ? lo / s.length : NaN;
}

export const QUANTILE_LEVELS = [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 0.95, 0.975, 0.99];

export function quantileTable(xs: number[], levels = QUANTILE_LEVELS): Record<string, number> {
  const s = sorted(xs);
  const out: Record<string, number> = {};
  for (const q of levels) out[`p${String(Math.round(q * 1000) / 10).replace(".", "_")}`] = quantileSorted(s, q);
  return out;
}

/** Weighted median (lower weighted median with interpolation-free rule). */
export function weightedQuantile(values: number[], weights: number[], q: number): number {
  const idx = values.map((_, i) => i).sort((a, b) => (values[a] as number) - (values[b] as number));
  const total = sum(weights);
  if (!(total > 0)) return NaN;
  let acc = 0;
  for (const i of idx) {
    acc += weights[i] as number;
    if (acc >= q * total) return values[i] as number;
  }
  return values[idx[idx.length - 1] as number] as number;
}

// ---------- Student-t ----------

function lgamma(x: number): number {
  // Lanczos approximation
  const g = 7;
  const c = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1 - x);
  x -= 1;
  let a = c[0] as number;
  const t = x + g + 0.5;
  for (let i = 1; i < g + 2; i++) a += (c[i] as number) / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

export function tLogPdf(x: number, df: number, loc: number, scale: number): number {
  const z = (x - loc) / scale;
  return (
    lgamma((df + 1) / 2) - lgamma(df / 2) - 0.5 * Math.log(df * Math.PI) - Math.log(scale) - ((df + 1) / 2) * Math.log(1 + (z * z) / df)
  );
}

/** Regularized incomplete beta via continued fraction (Numerical Recipes betacf). */
function betacf(a: number, b: number, x: number): number {
  const MAXIT = 200;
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

function incbeta(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  if (x < (a + 1) / (a + b + 2)) return (bt * betacf(a, b, x)) / a;
  return 1 - (bt * betacf(b, a, 1 - x)) / b;
}

export function tCdf(x: number, df: number, loc = 0, scale = 1): number {
  const t = (x - loc) / scale;
  const p = 0.5 * incbeta(df / 2, 0.5, df / (df + t * t));
  return t > 0 ? 1 - p : p;
}

export function normCdf(x: number): number {
  // Abramowitz-Stegun 7.1.26 via erf
  const s = x < 0 ? -1 : 1;
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return 0.5 * (1 + s * y);
}

export interface TFit {
  df: number;
  loc: number;
  scale: number;
  logLik: number;
  n: number;
}

/**
 * Maximum-likelihood Student-t fit: EM for loc/scale at each df on a grid, keep the best.
 * df is searched on 1.5..60 (60 is effectively normal).
 */
export function fitStudentT(xs: number[]): TFit {
  const n = xs.length;
  const grid: number[] = [];
  for (let df = 1.5; df <= 10; df += 0.25) grid.push(df);
  for (let df = 11; df <= 30; df += 1) grid.push(df);
  grid.push(40, 60);
  let best: TFit = { df: NaN, loc: NaN, scale: NaN, logLik: -Infinity, n };
  if (n < 5) return best;
  for (const df of grid) {
    let loc = median(xs);
    let scale = std(xs) || 1e-6;
    for (let it = 0; it < 200; it++) {
      const w = xs.map((x) => (df + 1) / (df + ((x - loc) / scale) ** 2));
      const sw = sum(w);
      const newLoc = sum(xs.map((x, i) => (w[i] as number) * x)) / sw;
      const newScale = Math.sqrt(sum(xs.map((x, i) => (w[i] as number) * (x - newLoc) ** 2)) / n);
      const done = Math.abs(newLoc - loc) < 1e-10 && Math.abs(newScale - scale) < 1e-10;
      loc = newLoc;
      scale = newScale;
      if (done) break;
    }
    const ll = sum(xs.map((x) => tLogPdf(x, df, loc, scale)));
    if (ll > best.logLik) best = { df, loc, scale, logLik: ll, n };
  }
  return best;
}
