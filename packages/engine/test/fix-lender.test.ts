import { describe, expect, it } from "vitest";
import {
  checkSwapQuote,
  concentration,
  debtAtRisk,
  health,
  marketStress,
  rankLoans,
  reconcileTotal,
  scenarioShortfall,
  sizeFixes,
  stalePriceBorrowing,
  watchList,
  type Loan,
} from "../src";
import { nvdaLoan } from "./loans";

describe("fix sizing", () => {
  // At a conservative shadow of 118: A = 10 x 118 x 0.7 = 826, D = 800, H = 1.0325.
  const prices = { NVDAx: "118" };

  it("sizes the three options to health 1.25", () => {
    const r = sizeFixes({
      loan: nvdaLoan(),
      prices,
      swapCost: "0.004",
      flashFee: "0.001",
      networkFeeUsd: "0.02",
    });
    expect(r.healthBefore!.toString()).toBe("1.0325");
    expect(r.targetHealth.toString()).toBe("1.25");
    const [repay, sell, add] = r.options;
    // x = 800 - 826 / 1.25 = 139.2
    expect(repay!.kind).toBe("repay-from-wallet");
    expect(repay!.amountUsd.toString()).toBe("139.2");
    expect(repay!.amountToken!.toString()).toBe("139.2");
    expect(repay!.healthAfter!.toString()).toBe("1.25");
    expect(repay!.costUsd.toString()).toBe("0.02");
    // s = (1.25 x 800 - 826) / (1.25 x 0.995 - 0.7) = 174 / 0.54375
    expect(sell!.kind).toBe("repay-with-collateral");
    expect(sell!.amountUsd.toFixed(4)).toBe("320.0000");
    expect(sell!.amountToken!.toFixed(4)).toBe((320 / 118).toFixed(4));
    expect(sell!.healthAfter!.toFixed(10)).toBe("1.2500000000");
    expect(sell!.costUsd.toFixed(2)).toBe("1.62"); // 320 x 0.005 + 0.02
    expect(sell!.feasible).toBe(true);
    // y = 174 / 0.7
    expect(add!.kind).toBe("add-collateral");
    expect(add!.amountUsd.toFixed(4)).toBe("248.5714");
    expect(add!.healthAfter!.toFixed(10)).toBe("1.2500000000");
    expect(r.cheapestCostUsd!.toString()).toBe("0.02");
  });

  it("returns zero amounts for a loan already above target", () => {
    const r = sizeFixes({ loan: nvdaLoan(), prices: { NVDAx: "200" } });
    expect(r.options.every((o) => o.amountUsd.isZero())).toBe(true);
    expect(r.cheapestCostUsd!.toString()).toBe("0");
  });

  it("marks infeasible options", () => {
    // Threshold above H_t x (1 - c): selling collateral removes more weighted value than debt.
    const high: Loan = nvdaLoan({
      collateral: [
        {
          asset: "NVDAx",
          amount: "10",
          oraclePrice: "128",
          liquidationThreshold: "0.995",
          isStock: true,
        },
      ],
      debt: [{ asset: "USDC", amount: "1200", price: "1" }],
    });
    const r = sizeFixes({ loan: high, prices, targetHealth: "1", swapCost: "0.01" });
    expect(r.options[1]!.feasible).toBe(false);
    expect(r.options[1]!.reason).toMatch(/cannot raise health/);
    // Not enough collateral to sell.
    const deep = nvdaLoan({ debt: [{ asset: "USDC", amount: "1250", price: "1" }] });
    const d = sizeFixes({ loan: deep, prices });
    expect(d.options[1]!.feasible).toBe(false);
    expect(d.options[1]!.reason).toMatch(/more collateral/);
  });

  it("adds a different collateral asset when asked", () => {
    const r = sizeFixes({
      loan: nvdaLoan(),
      prices,
      addAsset: { asset: "SPYx", price: "700", liquidationThreshold: "0.75" },
    });
    const add = r.options[2]!;
    expect(add.asset).toBe("SPYx");
    expect(add.amountUsd.toString()).toBe("232");
    expect(add.amountToken!.toFixed(6)).toBe((232 / 700).toFixed(6));
  });

  it("checks swap quotes against the guards", () => {
    const base = {
      priceImpact: "0.01",
      quotePrice: "127",
      shadowPrice: "128",
      quotedAtSec: 100,
      nowSec: 110,
    };
    expect(checkSwapQuote(base)).toEqual([]);
    expect(checkSwapQuote({ ...base, priceImpact: "0.021" })).toHaveLength(1);
    expect(checkSwapQuote({ ...base, quotePrice: "125" })[0]).toMatch(/1.5%/);
    expect(checkSwapQuote({ ...base, nowSec: 121 })[0]).toMatch(/re-quote/);
  });
});

const book = (): Loan[] => [
  nvdaLoan({ id: "a", owner: "w1" }), // H 1.12 at 128
  nvdaLoan({ id: "b", owner: "w2", debt: [{ asset: "USDC", amount: "600", price: "1" }] }), // H 1.493
  nvdaLoan({ id: "c", owner: "w3", debt: [{ asset: "USDC", amount: "880", price: "1" }] }), // H 1.018
  nvdaLoan({ id: "d", owner: "w1", debt: [{ asset: "USDC", amount: "100", price: "1" }] }),
];

describe("lender measures", () => {
  const shadows = { NVDAx: { price: "124", bandLow: "122" } };

  it("ranks loans, finds debt at risk and the watch list", () => {
    const ranked = rankLoans(book(), shadows);
    expect(ranked.map((r) => r.loan.id)).toEqual(["c", "a", "b", "d"]);
    // c at 122: 854 / 880 < 1
    expect(debtAtRisk(ranked)).toEqual({ debtUsd: expect.anything(), count: 1 });
    expect(debtAtRisk(ranked).debtUsd.toString()).toBe("880");
    // a at 124: 868/800 = 1.085
    expect(watchList(ranked).map((r) => r.loan.id)).toEqual(["a"]);
  });

  it("stresses gap scenarios with depth", () => {
    const loans = book();
    const s = scenarioShortfall(loans, "-0.10", { NVDAx: "100000" });
    // At 115.2: a 806.4/800 ok, c 806.4/880 hit.
    expect(s.liquidatableCount).toBe(1);
    expect(s.liquidatableDebtUsd.toString()).toBe("880");
    expect(s.assets[0]!.sellUsd.toString()).toBe("1152");
    expect(s.assets[0]!.depthCover!.toString()).toBe("0.01152");
    expect(s.shortfallUsd.toString()).toBe("0");
    const deep = scenarioShortfall(loans, "-0.40", { NVDAx: "1000" });
    // At 76.8 a, b and c fail; selling 2304 into 1000 of depth costs 2.304% on average.
    expect(deep.liquidatableCount).toBe(3);
    expect(deep.shortfallUsd.gt(0)).toBe(true);
    const nodepth = scenarioShortfall(loans, "-0.40", {});
    expect(nodepth.assets[0]!.depthCover).toBeNull();
    expect(nodepth.assets[0]!.concession.toString()).toBe("0.5");
  });

  it("measures concentration and reconciles totals", () => {
    const c = concentration(book(), 1);
    expect(c.topOwners[0]!.owner).toBe("w1"); // 800 + 100
    expect(c.share.toFixed(4)).toBe((900 / 2380).toFixed(4));
    expect(concentration([]).share.toString()).toBe("0");
    expect(reconcileTotal("2380", "2400").ok).toBe(true);
    expect(reconcileTotal("2300", "2400").ok).toBe(false);
    expect(reconcileTotal("1", "0").ok).toBe(false);
  });

  it("flags borrowing that passes only at the frozen price", () => {
    const after = nvdaLoan({ debt: [{ asset: "USDC", amount: "760", price: "1" }] }); // capacity 768 at 128
    const r = stalePriceBorrowing([
      {
        wallet: "w1",
        loanId: "a",
        kind: "borrow",
        atSec: 1,
        amountUsd: "200",
        loanAfter: after,
        shadowPrices: { NVDAx: "120" },
      },
      {
        wallet: "w2",
        loanId: "b",
        kind: "borrow",
        atSec: 2,
        amountUsd: "50",
        loanAfter: after,
        shadowPrices: { NVDAx: "128" },
      },
      {
        wallet: "w1",
        loanId: "a",
        kind: "withdraw",
        atSec: 3,
        amountUsd: "10",
        loanAfter: after,
        shadowPrices: { NVDAx: "110" },
      },
    ]);
    // At 120 capacity is 720: 40 over. At 110 capacity 660: 100 over, capped at the 10 withdrawn.
    expect(r.flags).toHaveLength(2);
    expect(r.flags[0]!.excessUsd.toString()).toBe("40");
    expect(r.flags[1]!.excessUsd.toString()).toBe("10");
    expect(r.totalUsd.toString()).toBe("50");
    expect(r.byWallet).toHaveLength(1);
  });

  it("bundles every measure for a market", () => {
    const m = marketStress(book(), shadows, { NVDAx: "100000" });
    expect(m.totalDebtUsd.toString()).toBe("2380");
    expect(m.scenarios.map((s) => s.gap.toString())).toEqual(["-0.05", "-0.1", "-0.2"]);
    expect(m.debtAtRisk.count).toBe(1);
    expect(health(m.ranked[0]!.loan)!.toFixed(4)).toBe("1.0182");
  });
});
