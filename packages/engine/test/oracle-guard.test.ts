import { describe, expect, it } from "vitest";
import { computeShadowPrice, guardGrade, isIdleOracle, ORACLE_IDLE_SEC, type Quote } from "../src";

// Recorded 13 Dec 2026 09:22 UTC: GLXY quotes (BingX and Bybit perps, Uniswap V4 on Robinhood
// chain) against Kamino Opening Bell's GLXY reserve, last refreshed 8 Oct 2026 11:31:38 UTC.
const NOW = Date.parse("2026-12-13T09:22:00Z") / 1000;
const ORACLE_REFRESH = Date.parse("2026-10-08T11:31:38Z") / 1000;
const ORACLE = 21.04502;
const quotes: Quote[] = [
  { id: "bingx", source: "perp", price: "9.37", liquidityUsd: "744622.36", lastTradeAt: NOW - 60 },
  { id: "bybit", source: "perp", price: "9.34", liquidityUsd: "40185.59", lastTradeAt: NOW - 60 },
  { id: "univ4", source: "ticker", price: "9.46", liquidityUsd: "633", lastTradeAt: NOW - 900 },
];

describe("GLXY idle reserve regression", () => {
  it("prices GLXY near $9.4 from three sources", () => {
    const s = computeShadowPrice({ quotes, nowSec: NOW });
    expect(s).not.toBeNull();
    expect(s!.price.toNumber()).toBeCloseTo(9.37, 2);
    expect(s!.sourceCount).toBe(3);
  });

  it("treats a reserve untouched for two months as idle, not frozen", () => {
    expect(isIdleOracle(ORACLE_REFRESH, NOW)).toBe(true);
    // A normal weekend freeze (Friday 20:00 ET to Sunday) is not idle.
    expect(isIdleOracle(NOW - 3 * 24 * 3600, NOW)).toBe(false);
    // A four-day holiday weekend is not idle either.
    expect(isIdleOracle(NOW - 4 * 24 * 3600, NOW)).toBe(false);
    expect(isIdleOracle(NOW - ORACLE_IDLE_SEC - 1, NOW)).toBe(true);
    expect(isIdleOracle(null, NOW)).toBe(false);
  });

  it("drops a grade A with few sources to C when the gap is implausible", () => {
    const s = computeShadowPrice({ quotes, nowSec: NOW })!;
    const gap = s.price.toNumber() / ORACLE - 1; // about -55%
    expect(gap).toBeLessThan(-0.5);
    expect(guardGrade("A", gap, s.sourceCount)).toBe("C");
    expect(guardGrade("B", 0.3, 4)).toBe("C");
  });

  it("keeps the grade for plausible gaps, many sources or no oracle", () => {
    expect(guardGrade("A", -0.04, 3)).toBe("A");
    expect(guardGrade("A", -0.3, 12)).toBe("A");
    expect(guardGrade("A", null, 3)).toBe("A");
    expect(guardGrade("B", 0.25, 2)).toBe("B");
  });
});
