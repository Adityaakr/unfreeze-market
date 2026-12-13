// Offline checks of the client against the program: IDL discriminators, symbols, the valuation
// math the web uses to size actions, and the committed devnet deployment. The program itself is
// covered by the LiteSVM suite in programs/replica-lending/tests.
import { createHash } from "node:crypto";
import { address } from "@solana/kit";
import { describe, expect, it } from "vitest";

import {
  REPLICA_DEPLOYMENT,
  REPLICA_LENDING_PROGRAM_ADDRESS,
  accountDiscriminator,
  accrued,
  decodeSymbol,
  encodeSymbol,
  health,
  instructionDiscriminator,
  limits,
  repayForHealth,
  type InstructionName,
  type Market,
} from "../src";

const sighash = (ns: string, name: string) =>
  createHash("sha256").update(`${ns}:${name}`).digest().subarray(0, 8);

describe("IDL", () => {
  const ixs: InstructionName[] = [
    "init_market",
    "set_market",
    "add_reserve",
    "set_reserve",
    "post_price",
    "init_obligation",
    "deposit",
    "withdraw",
    "borrow",
    "repay",
    "repay_with_collateral",
    "liquidate",
  ];
  it.each(ixs)("%s discriminator is Anchor's global sighash", (n) => {
    expect(Buffer.from(instructionDiscriminator(n))).toEqual(sighash("global", n));
  });
  it.each(["Market", "PriceFeed", "Obligation"] as const)("%s account discriminator", (n) => {
    expect(Buffer.from(accountDiscriminator(n))).toEqual(sighash("account", n));
  });
});

describe("symbols", () => {
  it("round-trips and pads to 8 bytes", () => {
    const b = encodeSymbol("TSLAx");
    expect(b.length).toBe(8);
    expect(decodeSymbol(b)).toBe("TSLAx");
  });
});

const ZERO = address("11111111111111111111111111111111");
const MINT = address("91gRYdgN8aS5zuKDXWcJ2CvBWvVMa8dsrS21PkzovAsv");
function market(): Market {
  return {
    admin: ZERO,
    keeper: ZERO,
    id: 0,
    protocol: "kamino",
    quoteMint: ZERO,
    quoteDecimals: 6,
    liquidityVault: ZERO,
    quoteTokenProgram: ZERO,
    closeFactorBps: 2000,
    borrowRateBps: 700,
    swapFeeBps: 50,
    maxPriceAgeSecs: 0n,
    totalDebt: 0n,
    bump: 255,
    reserves: [
      {
        slot: 0,
        mint: MINT,
        feed: ZERO,
        vault: ZERO,
        tokenProgram: ZERO,
        symbol: "TSLAx",
        decimals: 8,
        ltvBps: 5500,
        liqThresholdBps: 6500,
        liqBonusBps: 500,
        deposited: 0n,
      },
    ],
  };
}

describe("valuation", () => {
  // 10 TSLAx at $350.00, $2,500 debt: liquidation value 10 x 350 x 0.65 = 2,275 -> health 0.91.
  const m = market();
  const feeds = new Map([[MINT as string, { price: 350_00000000n }]]);
  const o = { deposits: [10n * 10n ** 8n, 0n, 0n, 0n, 0n, 0n, 0n, 0n], debt: 2_500_000_000n };

  it("matches health = sum(value x LT) / debt", () => {
    const l = limits(m, o, feeds);
    expect(l.collateral).toBe(3500_00000000n);
    expect(l.liquidation).toBe(2275_00000000n);
    expect(l.borrow).toBe(1925_00000000n);
    expect(health(l)).toBeCloseTo(0.91, 6);
  });

  it("what-if prices override the feed", () => {
    const l = limits(m, o, feeds, new Map([[MINT as string, 400_00000000n]]));
    expect(health(l)).toBeCloseTo(1.04, 6);
  });

  it("repayForHealth reaches the target", () => {
    const l = limits(m, o, feeds);
    const r = repayForHealth(l, 1.25, 6);
    const after = limits(m, { ...o, debt: o.debt - r }, feeds);
    expect(health(after)!).toBeGreaterThanOrEqual(1.25);
    expect(health(after)!).toBeLessThan(1.2501);
  });

  it("accrues simple interest rounded up", () => {
    expect(accrued(1_000_000n, 700, 365n * 86_400n)).toBe(70_000n);
    expect(accrued(1n, 700, 1n)).toBe(1n);
    expect(accrued(0n, 700, 1000n)).toBe(0n);
  });
});

describe("devnet deployment", () => {
  it("names the program and both replica markets with seeded loans", () => {
    expect(REPLICA_DEPLOYMENT.programId).toBe(REPLICA_LENDING_PROGRAM_ADDRESS);
    expect(REPLICA_DEPLOYMENT.markets.map((x) => x.key).sort()).toEqual([
      "jupiter-lend",
      "kamino-xstocks",
    ]);
    for (const mk of REPLICA_DEPLOYMENT.markets)
      for (const r of mk.reserves) {
        expect(Number(r.multiplier)).toBeGreaterThanOrEqual(1);
        expect(r.mainnetReserve).toBeTruthy();
      }
    expect(REPLICA_DEPLOYMENT.positions.length).toBeGreaterThanOrEqual(10);
  });
});

describe("keeper pricing", async () => {
  const { feedPrice, perUnitUsd, toPriceE8 } = await import("../src/server");
  const r = {
    mainnetMint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W",
    multiplier: "1.007474126658766",
  };
  const live = new Map([[r.mainnetMint, { perShareUsd: 712.47, at: "2026-12-13T07:00:00Z" }]]);

  it("frozen: holds the real oracle's price and last change, market closed", () => {
    const p = feedPrice(
      { mode: "frozen", priceUsd: "711.12", lastPriceChangeTs: 1_765_400_000 },
      r,
      live,
    );
    expect(p).toEqual({
      usd: "711.12",
      open: false,
      sourceChangeTs: 1_765_400_000n,
      source: "mainnet-oracle",
    });
  });

  it("publishing: posts CoinGecko's live price per share times the multiplier", () => {
    const p = feedPrice(
      { mode: "live", priceUsd: "711.12", lastPriceChangeTs: 1_765_400_000 },
      r,
      live,
    );
    expect(p.source).toBe("coingecko");
    expect(p.open).toBe(true);
    expect(p.sourceChangeTs).toBe(0n);
    expect(Number(p.usd)).toBeCloseTo(712.47 * 1.007474126658766, 6);
  });

  it("publishing without a CoinGecko price falls back to the real oracle", () => {
    const p = feedPrice(
      { mode: "live", priceUsd: "711.12", lastPriceChangeTs: null },
      r,
      new Map(),
    );
    expect(p).toEqual({ usd: "711.12", open: true, sourceChangeTs: 0n, source: "mainnet-oracle" });
  });

  it("price strings convert to the program's 1e8 scale", () => {
    expect(toPriceE8(perUnitUsd(100, "1"))).toBe(100_00000000n);
    expect(toPriceE8("0.000000015")).toBe(2n);
  });
});
