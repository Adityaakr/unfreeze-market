import { describe, expect, it } from "vitest";
import { base58, sfToString } from "../src/rpc";
import { inFreezeWindow } from "../src/schedule";
import Decimal from "decimal.js";
import { decodeObligation, decodeReserve, repriceObligation, SCOPE_PRICES_LEN, scopeChainPrice, type DecodedObligation, type ReservePricing } from "../src/sources/kamino";
import { jupOraclePrice, type JupVault } from "../src/sources/jupiter";
import { effectiveMultiplier } from "../src/sources/multipliers";

const ONE = 1n << 60n;
function putU128(buf: Buffer, off: number, v: bigint) {
  buf.writeBigUInt64LE(v & ((1n << 64n) - 1n), off);
  buf.writeBigUInt64LE(v >> 64n, off + 8);
}

describe("encoding helpers", () => {
  it("base58 encodes the system program and leading zeros", () => {
    expect(base58(new Uint8Array(32))).toBe("11111111111111111111111111111111");
    expect(base58(Uint8Array.from([0, 0, 1]))).toBe("112");
  });
  it("sfToString renders Kamino scaled fractions", () => {
    expect(sfToString(ONE * 127n + ONE / 2n)).toBe("127.5");
    expect(sfToString(0n)).toBe("0");
  });
});

describe("kamino decoders", () => {
  it("reads price and update time from a reserve", () => {
    const b = Buffer.alloc(8624);
    b.writeBigUInt64LE(480740005n, 16);
    putU128(b, 248, ONE * 349n + (ONE * 27n) / 100n);
    b.writeBigUInt64LE(1797107386n, 264);
    b.writeBigUInt64LE(8n, 272);
    const r = decodeReserve(b);
    expect(Number(r.marketPrice)).toBeCloseTo(349.27, 9);
    expect(r.marketPriceUpdatedTs).toBe(1797107386);
    expect(r.mintDecimals).toBe(8);
    expect(r.lastUpdateSlot).toBe(480740005n);
  });
  it("reads deposits, borrows and totals from an obligation", () => {
    const b = Buffer.alloc(2272);
    b.fill(7, 96, 128); // deposit reserve pubkey
    b.writeBigUInt64LE(1000n, 128);
    putU128(b, 136, ONE * 500n);
    b.fill(9, 1208, 1240); // borrow reserve pubkey
    putU128(b, 1208 + 88, ONE * 200n);
    putU128(b, 1208 + 104, ONE * 200n);
    putU128(b, 1192, ONE * 500n);
    putU128(b, 2224, ONE * 200n);
    putU128(b, 2256, ONE * 325n);
    const o = decodeObligation("Ob1", b);
    expect(o.deposits).toHaveLength(1);
    expect(o.deposits[0]!.marketValueUsd).toBe("500");
    expect(o.borrows).toHaveLength(1);
    expect(o.borrows[0]!.borrowedAmount).toBe("200");
    expect(o.depositedValueUsd).toBe("500");
    expect(o.borrowedAssetsValueUsd).toBe("200");
    expect(o.unhealthyBorrowUsd).toBe("325");
  });
});

describe("jupiter + multipliers + schedule", () => {
  it("scales Jupiter oracle prices by 1e15", () => {
    const v = { oraclePrice: "128503071709114304" } as unknown as JupVault;
    expect(jupOraclePrice(v)).toBe("128.503071709114304");
    expect(jupOraclePrice({ oraclePrice: "" } as unknown as JupVault)).toBeNull();
  });
  it("switches to the new multiplier at its effective time", () => {
    const m = { mint: "x", multiplier: 1.0017, newMultiplier: 1.0028, newMultiplierEffectiveAt: new Date("2026-12-02T01:30:00Z") };
    expect(effectiveMultiplier(m, new Date("2026-12-01T00:00:00Z"))).toBe(1.0017);
    expect(effectiveMultiplier(m, new Date("2026-12-12T00:00:00Z"))).toBe(1.0028);
  });
  it("knows the freeze window in New York time", () => {
    expect(inFreezeWindow(new Date("2026-12-12T21:00:00Z"))).toBe(true); // Sat
    expect(inFreezeWindow(new Date("2026-12-14T01:00:00Z"))).toBe(true); // Sun 20:00 ET
    expect(inFreezeWindow(new Date("2026-12-14T15:00:00Z"))).toBe(true); // Mon 10:00 ET
    expect(inFreezeWindow(new Date("2026-12-14T16:00:00Z"))).toBe(false); // Mon 11:00 ET
    expect(inFreezeWindow(new Date("2026-12-16T15:00:00Z"))).toBe(false); // Wed
    expect(inFreezeWindow(new Date("2026-12-19T00:30:00Z"))).toBe(true); // Fri 19:30 ET
  });
});

describe("kamino scope price", () => {
  // Opening Bell GLXY reserve 4v8hN3Dg..., read 2026-12-13: Scope feed 3t4JZcue..., chain [497];
  // the reserve's cached price was $21.05 from 8 Oct 2026, Scope said $9.32499 at Friday's close.
  const FEED = Buffer.alloc(32, 5);
  function reserve(): Buffer {
    const b = Buffer.alloc(8624);
    putU128(b, 248, ONE * 21n);
    b.writeBigUInt64LE(1791459098n, 264);
    FEED.copy(b, 5112);
    [497, 65535, 65535, 65535].forEach((v, i) => b.writeUInt16LE(v, 5144 + 2 * i));
    return b;
  }
  function prices(entries: Record<number, [bigint, bigint, bigint]>): Buffer {
    const b = Buffer.alloc(SCOPE_PRICES_LEN);
    for (const [i, [value, exp, ts]] of Object.entries(entries)) {
      const o = 40 + Number(i) * 56;
      b.writeBigUInt64LE(value, o);
      b.writeBigUInt64LE(exp, o + 8);
      b.writeBigUInt64LE(ts, o + 24);
    }
    return b;
  }
  it("reads the scope feed and chain from a reserve", () => {
    const r = decodeReserve(reserve());
    expect(r.scopeChain).toEqual([497]);
    expect(r.scopeFeed).toBe(base58(FEED));
    expect(Number(r.marketPrice)).toBe(21);
  });
  it("prices a chain from the OraclePrices account", () => {
    const p = prices({ 497: [932499n, 5n, 1797037199n] });
    expect(scopeChainPrice(p, [497])).toEqual({ price: "9.32499", updatedTs: 1797037199 });
    const two = prices({ 1: [2000n, 3n, 100n], 2: [15n, 1n, 90n] });
    expect(scopeChainPrice(two, [1, 2])).toEqual({ price: "3", updatedTs: 90 });
    expect(scopeChainPrice(p, [])).toBeNull();
    expect(scopeChainPrice(p, [3])).toBeNull(); // empty slot
    expect(scopeChainPrice(Buffer.alloc(10), [497])).toBeNull();
  });
});

describe("kamino obligation repricing", () => {
  // Shape of Opening Bell's largest loan (67oamEGW…): stored values from 3 Dec 2026, FWDI since fell.
  const ob: DecodedObligation = {
    obligation: "67oam", lastUpdateSlot: 1n, market: "m", owner: "w",
    deposits: [{ reserve: "fwdi", depositedAmount: "3134871000000", marketValueUsd: "11489333.56" }],
    borrows: [{ reserve: "usdc", borrowedAmount: "2498205843958.636", marketValueUsd: "3496663.62", bfAdjustedValueUsd: "3496663.62", cumulativeBorrowRateSf: 1000n }],
    depositedValueUsd: "11489333.56", bfAdjustedDebtUsd: "3496663.62", borrowedAssetsValueUsd: "3496663.62",
    allowedBorrowUsd: "2872333.39", unhealthyBorrowUsd: "4595733.42",
  };
  const pricing = (fwdi: string): Map<string, ReservePricing> => new Map([
    ["fwdi", { price: new Decimal(fwdi), decimals: 6, liquidityPerCtoken: new Decimal(1), cumulativeBorrowRateSf: 0n, loanToValuePct: 25, liquidationThresholdPct: 40 }],
    ["usdc", { price: new Decimal("1.0006"), decimals: 6, liquidityPerCtoken: new Decimal(1), cumulativeBorrowRateSf: 1001n, loanToValuePct: 0, liquidationThresholdPct: 0 }],
  ]);

  it("revalues collateral and debt at today's reserve state", () => {
    const r = repriceObligation(ob, pricing("2.64"))!;
    expect(Number(r.depositedValueUsd)).toBeCloseTo(3134871 * 2.64, 2);
    // borrowed x (reserve rate / obligation rate) x price
    expect(Number(r.debtValueUsd)).toBeCloseTo(2498205.843958636 * 1.001 * 1.0006, 2);
    // limits keep their stored ratio to collateral
    expect(Number(r.liquidationBorrowUsd) / Number(r.depositedValueUsd)).toBeCloseTo(0.4, 6);
    expect(Number(r.debtValueUsd) / Number(r.depositedValueUsd)).toBeCloseTo(0.3022, 3);
  });

  it("returns null when a reserve is missing", () => {
    const p = pricing("2.64");
    p.delete("usdc");
    expect(repriceObligation(ob, p)).toBeNull();
  });
});
