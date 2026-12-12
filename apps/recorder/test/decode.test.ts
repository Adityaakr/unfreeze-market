import { describe, expect, it } from "vitest";
import { base58, sfToString } from "../src/rpc";
import { inFreezeWindow } from "../src/schedule";
import { decodeObligation, decodeReserve } from "../src/sources/kamino";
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
