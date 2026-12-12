import { describe, expect, it } from "vitest";
import {
  checkQuote,
  explainFailure,
  guardFailure,
  quotePrice,
  type SwapQuote,
} from "../src/index.js";

const quote = (over: Partial<SwapQuote> = {}): SwapQuote =>
  ({
    inputMint: "A",
    outputMint: "B",
    inAmountRaw: "100000000", // 1 NVDAx (8 dp)
    outAmountRaw: "128315232", // 128.315232 USDC (6 dp)
    minOutAmountRaw: "127673656",
    slippageBps: 50,
    priceImpact: 0.0003,
    route: "GoonFi V2 100%",
    quotedAt: 1_000_000,
    build: {} as SwapQuote["build"],
    ...over,
  }) as SwapQuote;

describe("swap guards", () => {
  it("prices the quote per unit", () => {
    expect(quotePrice(quote(), 8, 6).toNumber()).toBeCloseTo(128.315232, 9);
  });
  it("passes a fresh, deep quote near the shadow price", () => {
    const g = checkQuote({
      quote: quote(),
      inputDecimals: 8,
      outputDecimals: 6,
      shadowPricePerShare: "127.95",
      inputMultiplier: "1.00282",
      now: 1_005_000,
    });
    expect(g.every((x) => x.ok)).toBe(true);
    expect(guardFailure(g)).toBeNull();
  });
  it("refuses >2% impact", () => {
    const g = checkQuote({
      quote: quote({ priceImpact: 0.025 }),
      inputDecimals: 8,
      outputDecimals: 6,
      now: 1_000_000,
    });
    expect(guardFailure(g)).toMatch(/move the market/);
  });
  it("refuses a quote >1.5% from shadow", () => {
    const g = checkQuote({
      quote: quote(),
      inputDecimals: 8,
      outputDecimals: 6,
      shadowPricePerShare: "140",
      now: 1_000_000,
    });
    expect(guardFailure(g)).toMatch(/shadow price/);
  });
  it("expires quotes after 20 s", () => {
    const g = checkQuote({ quote: quote(), inputDecimals: 8, outputDecimals: 6, now: 1_020_001 });
    expect(guardFailure(g)).toMatch(/expired/);
  });
  it("flags slippage above the cap", () => {
    const g = checkQuote({
      quote: quote({ slippageBps: 100 }),
      inputDecimals: 8,
      outputDecimals: 6,
      now: 1_000_000,
    });
    expect(guardFailure(g)).toMatch(/50 bps/);
  });
});

describe("plain-English failures", () => {
  it("explains insufficient token balance", () => {
    const logs = [
      "Program log: Error: insufficient funds",
      "Program TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb failed: custom program error: 0x1",
      "Program KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD failed: custom program error: 0x1",
    ];
    expect(explainFailure({ InstructionError: [3, { Custom: 1 }] }, logs)).toMatch(
      /does not hold enough/,
    );
  });
  it("maps anchor error names", () => {
    const logs = [
      "Program log: AnchorError occurred. Error Code: PriceTooOld. Error Number: 6017. Error Message: Price is too old.",
    ];
    expect(explainFailure({ InstructionError: [2, { Custom: 6017 }] }, logs)).toMatch(
      /oracle is frozen/,
    );
  });
  it("maps klend codes when only the number is logged", () => {
    const logs = [
      "Program KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD failed: custom program error: 0x1770",
    ];
    expect(explainFailure({ InstructionError: [1, { Custom: 6000 }] }, logs)).toMatch(
      /Kamino rejected/,
    );
  });
  it("explains missing SOL for fees", () => {
    expect(explainFailure("InsufficientFundsForFee", [])).toMatch(/SOL/);
  });
});
