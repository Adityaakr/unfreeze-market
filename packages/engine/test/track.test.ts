import { describe, expect, it } from "vitest";
import {
  bandFromErrors,
  beatRate,
  collateralFactor,
  crpsEnsemble,
  inBand,
  loanAtPrint,
  logError,
  ltvAtPrint,
  medianOf,
  passVerdict,
  pinballLoss,
  quantileOf,
  sortedAsc,
  weekendSafeLtv,
} from "../src";

/** Brute-force CRPS: E|X - y| - E|X - X'| / 2 over all ordered pairs. */
function crpsBrute(xs: number[], y: number): number {
  const n = xs.length;
  let a = 0;
  let b = 0;
  for (const x of xs) a += Math.abs(x - y);
  for (const x of xs) for (const z of xs) b += Math.abs(x - z);
  return a / n - b / (2 * n * n);
}

describe("track record scoring", () => {
  it("log error is ln(actual / forecast)", () => {
    expect(logError(100, 110)).toBeCloseTo(Math.log(1.1), 12);
    expect(logError(110, 100)).toBeCloseTo(-Math.log(1.1), 12);
    expect(() => logError(0, 1)).toThrow();
  });

  it("quantiles interpolate between order statistics", () => {
    const s = sortedAsc([4, 1, 3, 2, 5]);
    expect(quantileOf(s, 0)).toBe(1);
    expect(quantileOf(s, 1)).toBe(5);
    expect(quantileOf(s, 0.5)).toBe(3);
    expect(quantileOf(s, 0.25)).toBe(2);
    expect(quantileOf(s, 0.1)).toBeCloseTo(1.4, 12);
    expect(medianOf([])).toBeNull();
    expect(medianOf([2, 1, 4, 3])).toBe(2.5);
  });

  it("CRPS of a point forecast is the absolute error", () => {
    expect(crpsEnsemble([0.02], -0.01)).toBeCloseTo(0.03, 12);
  });

  it("CRPS matches the brute-force pair formula", () => {
    const xs = [-0.03, -0.01, 0, 0.004, 0.02, 0.05];
    for (const y of [-0.08, -0.01, 0.001, 0.03, 0.2])
      expect(crpsEnsemble(xs, y)).toBeCloseTo(crpsBrute(xs, y), 12);
  });

  it("CRPS rewards a sharp, centred ensemble over a wide one", () => {
    const sharp = [-0.005, 0, 0.005];
    const wide = [-0.05, 0, 0.05];
    expect(crpsEnsemble(sharp, 0.001)).toBeLessThan(crpsEnsemble(wide, 0.001));
    // and a wide one over a sharp one that is off centre
    expect(crpsEnsemble(wide, 0.04)).toBeLessThan(crpsEnsemble(sharp, 0.04));
  });

  it("pinball loss is asymmetric by level", () => {
    expect(pinballLoss(0, 0.9, 1)).toBeCloseTo(0.9, 12);
    expect(pinballLoss(0, 0.9, -1)).toBeCloseTo(0.1, 12);
    expect(pinballLoss(0, 0.5, -2)).toBeCloseTo(1, 12);
  });

  it("beat rate counts strict wins on absolute error", () => {
    expect(beatRate([0.01, -0.02, 0.03, 0.01], [0.02, 0.01, -0.03, -0.05])).toBe(0.5);
    expect(beatRate([], [])).toBeNull();
    expect(() => beatRate([1], [])).toThrow();
  });

  it("band comes from earlier standardized errors around the forecast", () => {
    const z = sortedAsc(Array.from({ length: 41 }, (_, i) => (i - 20) / 10)); // -2..2
    const b = bandFromErrors(100, 0.02, z, 0.95);
    expect(b.lo).toBeCloseTo(100 * Math.exp(0.02 * quantileOf(z, 0.025)), 10);
    expect(b.hi).toBeCloseTo(100 * Math.exp(0.02 * quantileOf(z, 0.975)), 10);
    expect(b.lo).toBeLessThan(100);
    expect(b.hi).toBeGreaterThan(100);
    expect(inBand(b, 100)).toBe(true);
    expect(inBand(b, b.lo - 1e-9)).toBe(false);
    expect(inBand(b, b.hi)).toBe(true);
  });

  it("pass verdict applies the 80% beat rate and the 90-97% coverage window", () => {
    expect(passVerdict(0.85, 0.95).pass).toBe(true);
    expect(passVerdict(0.79, 0.95)).toMatchObject({
      beatPass: false,
      coveragePass: true,
      pass: false,
    });
    expect(passVerdict(0.9, 0.98)).toMatchObject({
      beatPass: true,
      coveragePass: false,
      pass: false,
    });
    expect(passVerdict(0.9, 0.89).coveragePass).toBe(false);
    expect(passVerdict(null, 0.95).pass).toBeNull();
  });
});

describe("weekend-safe LTV", () => {
  it("single-stock collateral scales the liquidation LTV by the band low", () => {
    expect(weekendSafeLtv(0.65, 0.92)).toBeCloseTo(0.598, 12);
    // a band above the frozen price never loosens the market's own limit
    expect(weekendSafeLtv(0.65, 1.04)).toBeCloseTo(0.65, 12);
  });

  it("mixed collateral moves only the stock's share", () => {
    expect(collateralFactor(0.4, 0.9)).toBeCloseTo(0.96, 12);
    expect(weekendSafeLtv(0.7, 0.9, 0.4)).toBeCloseTo(0.672, 12);
    expect(collateralFactor(2, 0.9)).toBeCloseTo(0.9, 12); // share clamped to 1
  });

  it("a loan at the safe LTV sits exactly at liquidation when the print lands on the band low", () => {
    const liq = 0.65;
    const lo = 0.93;
    const safe = weekendSafeLtv(liq, lo, 0.7);
    expect(ltvAtPrint(safe, lo, 0.7)).toBeCloseTo(liq, 12);
    expect(loanAtPrint(safe, liq, lo + 0.001, 0.7).liquidatable).toBe(false);
    expect(loanAtPrint(safe, liq, lo - 0.001, 0.7).liquidatable).toBe(true);
  });

  it("shortfall appears only once LTV at the print passes 1", () => {
    expect(loanAtPrint(0.6, 0.65, 0.9).shortfallShare).toBe(0);
    const deep = loanAtPrint(0.6, 0.65, 0.5); // LTV 1.2
    expect(deep.ltvAtPrint).toBeCloseTo(1.2, 12);
    expect(deep.shortfallShare).toBeCloseTo(1 - 1 / 1.2, 12);
  });
});
