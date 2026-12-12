import { describe, expect, it } from "vitest";
import {
  borrowCapacity,
  bucketFor,
  bucketLabel,
  buildErrorDistribution,
  calibrationTable,
  collateralValue,
  concessionFromDepth,
  concessionFromQuote,
  debtValue,
  distanceToLiquidation,
  expectedLoss,
  health,
  liquidationCost,
  liquidationPrice,
  liquidationProbabilities,
  liquidationZ,
  loanToValue,
  medianAbsError,
  priorFit,
  probabilityBelow,
  riskLevel,
  shouldAct,
  standardizedError,
  viewLoan,
  weekendVolatility,
  weightedCollateral,
  type Loan,
} from "../src";
import { nvdaLoan } from "./loans";

const mixedLoan = (): Loan => ({
  id: "loan-2",
  owner: "wallet-2",
  market: "kamino-xstocks",
  collateral: [
    {
      asset: "NVDAx",
      amount: "10",
      oraclePrice: "128",
      liquidationThreshold: "0.7",
      isStock: true,
    },
    { asset: "TSLAx", amount: "2", oraclePrice: "350", liquidationThreshold: "0.6", isStock: true },
    { asset: "USDC", amount: "100", oraclePrice: "1", liquidationThreshold: "0.9", isStock: false },
  ],
  debt: [{ asset: "USDC", amount: "1000", price: "1", borrowFactor: "1" }],
});

describe("health", () => {
  it("computes H, values and LTV", () => {
    const l = nvdaLoan();
    expect(debtValue(l).toString()).toBe("800");
    expect(collateralValue(l).toString()).toBe("1280");
    expect(weightedCollateral(l).toString()).toBe("896");
    expect(health(l)!.toString()).toBe("1.12");
    expect(health(l, { NVDAx: "120" })!.toString()).toBe("1.05");
    expect(loanToValue(l)!.toString()).toBe("0.625");
    expect(borrowCapacity(l).toString()).toBe("768");
    expect(health({ ...l, debt: [] })).toBeNull();
    expect(loanToValue({ ...l, collateral: [] })).toBeNull();
  });

  it("applies borrow factors to debt", () => {
    const l = {
      ...nvdaLoan(),
      debt: [{ asset: "USDC", amount: "800", price: "1", borrowFactor: "1.25" }],
    };
    expect(debtValue(l).toString()).toBe("1000");
    expect(health(l)!.toString()).toBe("0.896");
  });

  it("finds the liquidation price and distance", () => {
    const l = nvdaLoan();
    // p* = 800 / (10 x 0.7)
    expect(liquidationPrice(l, "NVDAx")!.toFixed(6)).toBe("114.285714");
    expect(distanceToLiquidation("128", liquidationPrice(l, "NVDAx"))!.toFixed(4)).toBe("0.1200");
    expect(liquidationPrice(l, "TSLAx")).toBeNull();
    expect(distanceToLiquidation("1", null)).toBeNull();
    // Other collateral covers the debt: no liquidation price.
    const safe = { ...mixedLoan(), debt: [{ asset: "USDC", amount: "100", price: "1" }] };
    expect(liquidationPrice(safe, "NVDAx")).toBeNull();
    // Mixed: (1000 - 2 x 350 x 0.6 - 100 x 0.9) / 7 = 70
    expect(liquidationPrice(mixedLoan(), "NVDAx")!.toString()).toBe("70");
  });

  it("restates a loan at shadow and conservative prices", () => {
    const v = viewLoan(nvdaLoan(), { NVDAx: { price: "120", bandLow: "118" } });
    expect(v.healthNow!.toString()).toBe("1.12");
    expect(v.healthShadow!.toString()).toBe("1.05");
    expect(v.healthConservative!.toString()).toBe("1.0325");
    expect(v.collateralUsdShadow.toString()).toBe("1200");
    const a = v.assets[0]!;
    expect(a.distanceShadow!.toFixed(4)).toBe("0.0500");
    expect(a.distanceConservative!.toFixed(4)).toBe("0.0325");
    expect(a.distanceOracle!.toFixed(4)).toBe("0.1200");
    const none = viewLoan(nvdaLoan(), {});
    expect(none.assets[0]!.shadowPrice).toBeNull();
    expect(none.healthShadow!.toString()).toBe("1.12");
  });

  it("maps health to one risk colour", () => {
    expect(riskLevel("0.99")).toBe("at-risk");
    expect(riskLevel("1")).toBe("watch");
    expect(riskLevel("1.149")).toBe("watch");
    expect(riskLevel("1.15")).toBe("safe");
    expect(riskLevel(null)).toBe("safe");
  });
});

describe("probability", () => {
  it("standardises errors and measures weekend volatility", () => {
    expect(standardizedError("110", "100", 0.05)).toBeCloseTo(Math.log(1.1) / 0.05, 10);
    expect(() => standardizedError("1", "1", 0)).toThrow();
    const vol = weekendVolatility([
      { fridayClose: "100", mondayOpen: "102" },
      { fridayClose: "100", mondayOpen: "98" },
      { fridayClose: "100", mondayOpen: "100" },
    ]);
    expect(vol).toBeCloseTo(0.020002, 4);
  });

  it("buckets hours", () => {
    expect([0, 1.9, 2, 5, 6, 13, 30, 60].map(bucketFor)).toEqual([0, 0, 1, 1, 2, 3, 4, 5]);
    expect(bucketLabel(0)).toBe("0-2h");
    expect(bucketLabel(5)).toBe("48h+");
  });

  it("uses the empirical distribution with sample size and a t fit beside it", () => {
    const obs = Array.from({ length: 200 }, (_, i) => ({
      hoursToCheckpoint: 30,
      z: (i - 99.5) / 50,
    }));
    const dist = buildErrorDistribution(obs);
    const r = probabilityBelow(0, 30, dist);
    expect(r.probability).toBeCloseTo(0.5, 10);
    expect(r.sampleSize).toBe(200);
    expect(r.lowSample).toBe(false);
    expect(r.method).toBe("empirical");
    expect(r.studentT).toBeCloseTo(0.5, 2);
    const small = probabilityBelow(
      -1,
      1,
      buildErrorDistribution(obs.slice(0, 50).map((o) => ({ ...o, hoursToCheckpoint: 1 }))),
    );
    expect(small.lowSample).toBe(true);
    expect(small.sampleSize).toBe(50);
  });

  it("falls back to the Student-t prior on an empty bucket", () => {
    const r = probabilityBelow(-1, 65.5, buildErrorDistribution([]));
    expect(r.method).toBe("student-t-prior");
    expect(r.sampleSize).toBe(0);
    expect(r.probability).toBe(r.studentT);
    expect(r.probability).toBeGreaterThan(0.1);
    expect(r.probability).toBeLessThan(0.25);
    // Fewer hours left: less uncertainty, lower probability of a -1 sigma move.
    expect(probabilityBelow(-1, 3, buildErrorDistribution([])).probability).toBeLessThan(
      r.probability,
    );
    expect(priorFit(1000).scale).toBeCloseTo(Math.sqrt(0.5), 10);
  });

  it("solves for the move that ends the loan", () => {
    const l = nvdaLoan();
    // Shadow 120, sigma 0.05: z* = ln(114.2857/120) / 0.05
    const z = liquidationZ(l, { NVDAx: "120" }, { NVDAx: 0.05 });
    expect(z).toBeCloseTo(Math.log(114.2857142857 / 120) / 0.05, 6);
    expect(liquidationZ({ ...l, debt: [] }, { NVDAx: "120" }, { NVDAx: 0.05 })).toBe(-Infinity);
    const underwater = { ...l, debt: [{ asset: "USDC", amount: "1e30", price: "1" }] };
    expect(liquidationZ(underwater, { NVDAx: "120" }, { NVDAx: 0.05 })).toBe(Infinity);
    expect(() => liquidationZ(l, {}, {})).toThrow();
  });

  it("gives T1 and by-T2 probabilities", () => {
    const obs = [
      ...Array.from({ length: 120 }, (_, i) => ({ hoursToCheckpoint: 30, z: (i - 59.5) / 40 })),
      ...Array.from({ length: 120 }, (_, i) => ({ hoursToCheckpoint: 50, z: (i - 59.5) / 30 })),
    ];
    const dist = buildErrorDistribution(obs);
    const p = liquidationProbabilities(nvdaLoan(), { NVDAx: "120" }, { NVDAx: 0.05 }, dist, 30, 50);
    expect(p.t1.sampleSize).toBe(120);
    expect(p.t1.probability).toBeGreaterThan(0);
    expect(p.t2.probability).toBeGreaterThanOrEqual(p.t1.probability);
    const none = liquidationProbabilities(
      { ...nvdaLoan(), debt: [] },
      { NVDAx: "120" },
      { NVDAx: 0.05 },
      dist,
      30,
      50,
    );
    expect(none.t1.probability).toBe(0);
    expect(none.t2.zStar).toBeNull();
    const sure = liquidationProbabilities(
      { ...nvdaLoan(), debt: [{ asset: "USDC", amount: "1e30", price: "1" }] },
      { NVDAx: "120" },
      { NVDAx: 0.05 },
      dist,
      30,
      50,
    );
    expect(sure.t2.probability).toBe(1);
  });

  it("builds a calibration table and median absolute error", () => {
    const t = calibrationTable([
      { probability: 0.1, happened: true },
      { probability: 0.12, happened: false },
      { probability: 0.9, happened: true },
    ]);
    const bin = t.find((b) => b.from === 0.1)!;
    expect(bin.n).toBe(2);
    expect(bin.observedRate).toBe(0.5);
    expect(t.find((b) => b.from === 0.7)!.n).toBe(1);
    expect(
      medianAbsError([
        { forecast: "101", reference: "100" },
        { forecast: "97", reference: "100" },
      ]),
    ).toEqual({ mae: 0.02, n: 2 });
    expect(medianAbsError([]).n).toBe(0);
  });
});

describe("cost if liquidated", () => {
  it("prices penalty, concession and the shortfall flag", () => {
    const c = liquidationCost({
      debtUsd: "800",
      closeFactor: "0.5",
      liquidationBonus: "0.05",
      concession: "0.02",
    });
    expect(c.debtRepaidUsd.toString()).toBe("400");
    expect(c.collateralSeizedUsd.toString()).toBe("420");
    expect(c.penaltyUsd.toString()).toBe("20");
    expect(c.concessionUsd.toString()).toBe("8.4");
    expect(c.saleProceedsUsd.toString()).toBe("411.6");
    expect(c.shortfall).toBe(false);
    const bad = liquidationCost({
      debtUsd: "800",
      closeFactor: "2",
      liquidationBonus: "0.05",
      concession: "0.1",
    });
    expect(bad.debtRepaidUsd.toString()).toBe("800");
    expect(bad.shortfall).toBe(true);
    expect(bad.shortfallUsd.toString()).toBe("44");
  });

  it("computes expected loss and the act rule", () => {
    const c = liquidationCost({
      debtUsd: "800",
      closeFactor: "1",
      liquidationBonus: "0.05",
      concession: "0.01",
    });
    const el = expectedLoss(0.25, c);
    expect(el.toString()).toBe("12.1"); // 0.25 x (40 + 8.4)
    expect(expectedLoss(2, c).toString()).toBe("48.4");
    expect(shouldAct(el, "5")).toBe(true);
    expect(shouldAct(el, "20")).toBe(false);
    expect(shouldAct(el, null)).toBe(false);
  });

  it("derives concession from depth and quotes", () => {
    expect(concessionFromDepth("50000", "100000").toString()).toBe("0.005");
    expect(concessionFromDepth("1e9", "100").toString()).toBe("0.5");
    expect(concessionFromDepth("10", null).toString()).toBe("0.5");
    expect(concessionFromDepth("0", "1").toString()).toBe("0");
    expect(concessionFromQuote("10", "1254.4", "128").toString()).toBe("0.02");
    expect(concessionFromQuote("10", "2000", "128").toString()).toBe("0");
    expect(concessionFromQuote("0", "1", "128").toString()).toBe("0");
  });
});
