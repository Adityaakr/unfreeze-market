import { describe, expect, it } from "vitest";
import {
  buildErrorDistribution,
  buildQuotePayload,
  canonicalQuoteJson,
  capacityCheck,
  coverPayout,
  dropFraction,
  ecdf,
  excessKurtosis,
  fitStudentT,
  gapReturn,
  largestGaps,
  loadFactor,
  maxPayout,
  normalCdf,
  oracleMode,
  oracleMoved,
  payoutStats,
  priceCoverConditional,
  priceCoverUnconditional,
  quantile,
  regIncBeta,
  stdev,
  studentTCdf,
  studentTPdf,
  studentTQuantile,
  utilisationAfter,
  type WeekendGap,
} from "../src";

const terms = { notionalUsd: "10000", strike: "0.05", width: "0.10" };

/** Deterministic weekend history: mostly small moves with a few large drops. */
const history = (): WeekendGap[] => {
  const out: WeekendGap[] = [];
  for (let i = 0; i < 200; i++) {
    const r = Math.sin(i * 1.7) * 0.02 + (i % 50 === 7 ? -0.12 : 0) + (i % 67 === 3 ? -0.07 : 0);
    out.push({ date: `w${i}`, fridayClose: "100", mondayOpen: (100 * Math.exp(r)).toFixed(6) });
  }
  return out;
};

describe("payoff", () => {
  it("pays the put spread on the drop", () => {
    expect(dropFraction("100", "90").toString()).toBe("0.1");
    expect(dropFraction("100", "110").toString()).toBe("0");
    expect(coverPayout(terms, "100", "97").toString()).toBe("0");
    expect(coverPayout(terms, "100", "90").toString()).toBe("500");
    expect(coverPayout(terms, "100", "50").toString()).toBe("1000");
    expect(maxPayout(terms).toString()).toBe("1000");
  });

  it("lists the largest gaps", () => {
    const g = largestGaps(history(), 3);
    expect(g).toHaveLength(3);
    expect(g[0]!.return).toBeLessThanOrEqual(g[1]!.return);
    expect(g[0]!.return).toBeLessThan(-0.1);
    expect(gapReturn({ date: "x", fridayClose: "100", mondayOpen: "100" })).toBe(0);
  });
});

describe("pricing", () => {
  it("prices from history with a t tail check and a stress load", () => {
    const p = priceCoverUnconditional(terms, history());
    expect(p.mode).toBe("unconditional");
    expect(p.empirical.n).toBe(200);
    expect(p.probabilityOfPayout).toBeCloseTo(p.empirical.probabilityOfPayout, 12);
    expect(p.probabilityOfPayout).toBeGreaterThan(0);
    expect(p.fairUsd.gte(p.empirical.expectedPayout)).toBe(true);
    expect(p.fairUsd.gte(p.studentT.expectedPayout)).toBe(true);
    expect(p.stressUsd.gt(p.fairUsd)).toBe(true);
    expect(p.lambda.toString()).toBe("0.25");
    expect(p.premiumUsd.gte(p.fairUsd.plus(p.stressUsd.mul("0.25")))).toBe(true);
    expect(p.premiumUsd.decimalPlaces()).toBeLessThanOrEqual(2);
    expect(p.maxPayoutUsd.toString()).toBe("1000");
    const busy = priceCoverUnconditional(terms, history(), { utilisation: 0.8 });
    expect(busy.premiumUsd.gt(p.premiumUsd)).toBe(true);
  });

  it("computes payout stats over scenarios", () => {
    const s = payoutStats(terms, [Math.log(0.9), 0, 0, 0]);
    expect(s.expectedPayout.toFixed(6)).toBe("125.000000");
    expect(s.probabilityOfPayout).toBe(0.25);
    expect(s.stressPayout.toFixed(6)).toBe("500.000000");
    expect(() => payoutStats(terms, [])).toThrow();
  });

  it("prices in the weekend conditional on the shadow price", () => {
    const dist = buildErrorDistribution(
      Array.from({ length: 150 }, (_, i) => ({ hoursToCheckpoint: 20, z: (i - 74.5) / 40 })),
    );
    const otm = priceCoverConditional(terms, {
      referenceClose: "100",
      shadowPrice: "100",
      sigma: 0.03,
      hoursToSettlement: 20,
      dist,
    });
    const itm = priceCoverConditional(terms, {
      referenceClose: "100",
      shadowPrice: "88",
      sigma: 0.03,
      hoursToSettlement: 20,
      dist,
    });
    expect(otm.mode).toBe("conditional");
    expect(itm.fairUsd.gt(otm.fairUsd)).toBe(true);
    // In the money (12% drop, strike 5%): intrinsic is 700; fair sits near it.
    expect(itm.fairUsd.toNumber()).toBeGreaterThan(600);
    expect(itm.fairUsd.toNumber()).toBeLessThan(800);
    expect(itm.probabilityOfPayout).toBeGreaterThan(0.9);
    const empty = priceCoverConditional(terms, {
      referenceClose: "100",
      shadowPrice: "100",
      sigma: 0.03,
      hoursToSettlement: 20,
      dist: buildErrorDistribution([]),
    });
    expect(empty.empirical.n).toBe(empty.studentT.n);
  });

  it("raises the load with utilisation and enforces capacity", () => {
    expect(loadFactor(0).toString()).toBe("0.25");
    expect(loadFactor(1).toString()).toBe("1");
    expect(loadFactor(5).toString()).toBe("1");
    const pool = {
      capitalUsd: "100000",
      exposureUsd: "98500",
      stockCapUsd: "50000",
      stockExposureUsd: "10000",
    };
    expect(utilisationAfter(pool, terms)).toBeCloseTo(0.995, 10);
    expect(utilisationAfter({ ...pool, capitalUsd: "0" }, terms)).toBe(1);
    expect(capacityCheck(pool, terms).ok).toBe(true);
    expect(capacityCheck({ ...pool, exposureUsd: "99500" }, terms).ok).toBe(false);
    expect(capacityCheck({ ...pool, stockExposureUsd: "49500" }, terms).reason).toMatch(/stock/);
  });

  it("builds the signed-quote payload in integer units", () => {
    const q = buildQuotePayload({
      stock: "NVDA",
      series: "1797037200",
      terms,
      premiumUsd: "12.345",
      nowSec: 1000,
      nonce: "n1",
    });
    expect(q).toEqual({
      stock: "NVDA",
      series: "1797037200",
      strikeBps: 500,
      widthBps: 1000,
      notional: "10000000000",
      premium: "12345000",
      maxPayout: "1000000000",
      expiry: 1060,
      nonce: "n1",
    });
    expect(canonicalQuoteJson(q)).toBe(
      '{"expiry":1060,"maxPayout":"1000000000","nonce":"n1","notional":"10000000000","premium":"12345000","series":"1797037200","stock":"NVDA","strikeBps":500,"widthBps":1000}',
    );
  });
});

describe("stats", () => {
  it("matches known values", () => {
    expect(stdev([1, 2, 3, 4])).toBeCloseTo(1.290994, 5);
    expect(stdev([1])).toBeNaN();
    expect(quantile([3, 1, 2], 0.5)).toBe(2);
    expect(quantile([], 0.5)).toBeNaN();
    expect(ecdf([1, 2, 3], 2)).toBeCloseTo(2 / 3, 12);
    expect(excessKurtosis([1, 2])).toBeNaN();
    expect(normalCdf(0)).toBeCloseTo(0.5, 7);
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 4);
    expect(regIncBeta(0.5, 2, 2)).toBeCloseTo(0.5, 10);
    expect(studentTCdf(0, 5)).toBeCloseTo(0.5, 12);
    expect(studentTCdf(2.015, 5)).toBeCloseTo(0.95, 3);
    expect(studentTCdf(-2.015, 5)).toBeCloseTo(0.05, 3);
    expect(studentTCdf(Infinity, 5)).toBe(1);
    expect(studentTPdf(0, 1)).toBeCloseTo(1 / Math.PI, 10);
    expect(studentTQuantile(0.975, 10)).toBeCloseTo(2.228, 3);
    expect(studentTQuantile(0, 10)).toBe(-Infinity);
  });

  it("fits a Student-t by moments", () => {
    const xs = Array.from(
      { length: 500 },
      (_, i) => Math.tan(((i + 0.5) / 500 - 0.5) * 2.6) * 0.01,
    );
    const f = fitStudentT(xs);
    expect(f.nu).toBeGreaterThanOrEqual(2.5);
    expect(f.nu).toBeLessThan(30);
    expect(f.n).toBe(500);
    const flat = fitStudentT([1, 2, 3, 4, 5, 6]);
    expect(flat.nu).toBe(30);
    expect(() => fitStudentT([1])).toThrow();
  });
});

describe("oracle mode", () => {
  const sat = 1797108650;
  const mon = Date.parse("2026-12-15T15:00:00Z") / 1000;
  it("tells frozen from live and fresh from stale", () => {
    expect(oracleMode(sat - 70000, sat)).toBe("frozen");
    expect(oracleMode(sat - 60, sat)).toBe("live");
    expect(oracleMode(mon - 60, mon)).toBe("fresh");
    expect(oracleMode(mon - 7200, mon)).toBe("stale");
    expect(oracleMoved({ price: "1", lastUpdateSec: 1 }, { price: "1", lastUpdateSec: 1 })).toBe(
      false,
    );
    expect(oracleMoved({ price: "1", lastUpdateSec: 1 }, { price: "1", lastUpdateSec: 2 })).toBe(
      true,
    );
  });
});
