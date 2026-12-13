import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import {
  amountToUi,
  classifyOracle,
  compareReadings,
  decodeStreamReport,
  effectiveMultiplier,
  getRatioAtTick,
  jupiterPositionToLoan,
  lastPriceChangeFromHistory,
  pricePerShare,
  reportMatchesApi,
  uiToRaw,
  type JupVault,
  type KaminoReserveHistoryPoint,
  type OracleReading,
} from "../src/index.js";
import { NVDAX_STREAM_B64 } from "./fixtures/nvdax-stream.js";
import { isRetryable } from "../src/rpc.js";

describe("tick math", () => {
  it("tick 0 is ratio 1 in Q48", () => {
    expect(getRatioAtTick(0)).toBe(1n << 48n);
  });
  it("matches 1.0015^tick", () => {
    for (const t of [-5000, -129, -1, 1, 777, 2926, 9000]) {
      const got = new Decimal(getRatioAtTick(t).toString()).div(new Decimal(2).pow(48));
      const want = new Decimal(1.0015).pow(t);
      expect(got.div(want).sub(1).abs().toNumber()).toBeLessThan(1e-9);
    }
  });
});

describe("scaled ui multiplier", () => {
  it("uses the new multiplier once effective", () => {
    expect(effectiveMultiplier("1.0017", "1.0028", 100, 99)).toBe("1.0017");
    expect(effectiveMultiplier("1.0017", "1.0028", 100, 100)).toBe("1.0028");
    expect(effectiveMultiplier("1", "1", 0, 100)).toBe("1");
  });
  it("converts between raw, ui and per-share", () => {
    expect(amountToUi("10", "1.5").toString()).toBe("15");
    expect(uiToRaw("15", 8, "1.5")).toBe(1_000_000_000n);
    expect(pricePerShare("150", "1.5").toString()).toBe("100");
  });
});

describe("oracle mode", () => {
  it("classifies by age of last price change", () => {
    expect(classifyOracle(null, 1000)).toBe("unknown");
    expect(classifyOracle(1000, 1000 + 60)).toBe("live");
    expect(classifyOracle(1000, 1000 + 16 * 60)).toBe("frozen");
  });
  it("compares two reads", () => {
    const a = { reserve: "r", priceUsd: "1" } as OracleReading;
    expect(compareReadings(a, { ...a })).toBe("frozen");
    expect(compareReadings(a, { ...a, priceUsd: "2" })).toBe("live");
  });
});

describe("chainlink data streams account", () => {
  const data = Uint8Array.from(Buffer.from(NVDAX_STREAM_B64, "base64"));
  const rep = decodeStreamReport(data)!;
  it("decodes price, status and last price change", () => {
    expect(rep.price).toBe(128503071709114304057n);
    expect(rep.marketStatus).toBe(5);
    // Friday 2026-12-11 20:02 ET: the overnight session close.
    expect(new Date(rep.lastPriceChangeTs * 1000).toISOString()).toBe("2026-12-12T01:02:00.000Z");
    expect(rep.observationTs).toBeGreaterThan(rep.lastPriceChangeTs);
  });
  it("validates against the API price", () => {
    expect(reportMatchesApi(rep, "128503071709114304")).toBe(true);
    expect(reportMatchesApi(rep, "140000000000000000")).toBe(false);
  });
});

describe("kamino price history", () => {
  const pt = (h: string, p: string): KaminoReserveHistoryPoint => ({
    timestamp: `2026-12-12T${h}:00:00.000Z`,
    metrics: {
      symbol: "X",
      assetOraclePriceUSD: p,
      borrowTvl: "0",
      depositTvl: "0",
      liquidationThreshold: 0.6,
      loanToValue: 0.5,
      borrowFactor: 100,
    },
  });
  const hist = [
    pt("18", "1.1"),
    pt("19", "1.2"),
    pt("20", "1.3"),
    pt("21", "1.3"),
    pt("22", "1.3"),
  ];
  it("finds the first hour of the latest flat run", () => {
    expect(lastPriceChangeFromHistory(hist)).toBe(Date.parse("2026-12-12T20:00:00Z") / 1000);
  });
  it("returns now when the live price moved since the last point", () => {
    expect(lastPriceChangeFromHistory(hist, "1.31", 42)).toBe(42);
    expect(lastPriceChangeFromHistory(hist, "1.3", 42)).toBe(
      Date.parse("2026-12-12T20:00:00Z") / 1000,
    );
  });
});

describe("jupiter loan math", () => {
  const vault = {
    id: 80,
    address: "V",
    supplyToken: {
      address: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
      symbol: "NVDAx",
      decimals: 8,
    },
    borrowToken: { address: "USDC", symbol: "USDC", decimals: 6 },
    collateralFactor: "650",
    liquidationThreshold: "750",
    oraclePrice: "128503071709114304",
    oraclePriceLiquidate: "128503071709114304",
  } as unknown as JupVault;
  it("computes LTV and health from amounts and the vault oracle", () => {
    const loan = jupiterPositionToLoan({
      vault,
      nftId: 1,
      owner: "o",
      supply: new Decimal(10),
      borrow: new Decimal(642.515358545571),
      supplyRaw: "1000000000",
      borrowRaw: "642515358",
      tick: 0,
    });
    expect(Number(loan.ltv)).toBeCloseTo(0.5, 9);
    expect(Number(loan.health)).toBeCloseTo(1.5, 9);
    expect(loan.liquidationLtv).toBe("0.75");
    expect(loan.hasStockCollateral).toBe(true);
    expect(loan.id).toBe("jup:80:1");
  });
});

describe("rpc backoff", () => {
  it("retries kit transport errors by status code, not message", () => {
    // What @solana/kit's production build throws for an HTTP 429 from the RPC.
    const prod429 = Object.assign(
      new Error("Solana error #8100002; Decode this error by running `npx @solana/errors decode`"),
      { context: { __code: 8100002, statusCode: 429 } },
    );
    expect(isRetryable(prod429)).toBe(true);
    expect(isRetryable(Object.assign(new Error("x"), { context: { statusCode: 503 } }))).toBe(true);
    expect(isRetryable(Object.assign(new Error("x"), { context: { statusCode: 400 } }))).toBe(
      false,
    );
    expect(isRetryable(new Error("HTTP error (429): Too Many Requests"))).toBe(true);
    expect(isRetryable(new Error("custom program error: 0x1"))).toBe(false);
  });
});
