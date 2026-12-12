import { getAddressDecoder } from "@solana/kit";
import { describe, expect, it } from "vitest";

import type { Series, WithAddress } from "../src";
import type { Policy } from "../src";
import { planKeeperActions, planPolicyActions, type OraclePrice } from "../src/keeper";
import { usdToMicro } from "../src/oracle";

const FREEZE = 1_000_000;
const SETTLE = FREEZE + 221_400;
const addr = (n: number) => getAddressDecoder().decode(new Uint8Array(32).fill(n));

function series(stock: string, status: Series["status"], n: number): WithAddress<Series> {
  return {
    address: addr(n),
    pool: addr(99),
    stock,
    freezeTs: BigInt(FREEZE),
    settleTs: BigInt(SETTLE),
    referenceClose: status === "open" ? 0n : 127_470_000n,
    settlementPrice: 0n,
    status,
    settledAt: 0n,
    policies: 0,
    totalNotional: 0n,
    totalPremium: 0n,
    locked: 0n,
    paid: 0n,
    bump: 255,
  };
}

const px = (price: bigint, publishedAt: number | null): OraclePrice => ({
  price,
  publishedAt,
  lastChangeAt: null,
  source: "test",
});

describe("planKeeperActions", () => {
  it("does nothing before the freeze", () => {
    const s = [series("NVDA", "open", 1)];
    expect(
      planKeeperActions(s, new Map([["NVDA", px(1n, FREEZE)]]), FREEZE - 1).filter(
        (a) => a.kind !== "wait",
      ),
    ).toEqual([]);
  });

  it("marks the freeze with the held oracle price", () => {
    const s = [series("NVDA", "open", 1)];
    const a = planKeeperActions(s, new Map([["NVDA", px(127_470_000n, FREEZE)]]), FREEZE + 60);
    expect(a).toEqual([
      { kind: "freeze", series: addr(1), stock: "NVDA", price: 127_470_000n, source: "test" },
    ]);
  });

  it("waits for the oracle to publish after the open, then settles", () => {
    const s = [series("NVDA", "frozen", 1)];
    expect(
      planKeeperActions(s, new Map([["NVDA", px(130_000_000n, SETTLE - 5)]]), SETTLE + 30)[0],
    ).toMatchObject({ kind: "wait" });
    expect(
      planKeeperActions(s, new Map([["NVDA", px(130_000_000n, SETTLE + 12)]]), SETTLE + 30)[0],
    ).toMatchObject({ kind: "settle", price: 130_000_000n });
    // Not yet at the settlement time: nothing to do.
    expect(planKeeperActions(s, new Map([["NVDA", px(130_000_000n, SETTLE)]]), SETTLE - 1)).toEqual(
      [],
    );
  });

  it("never acts without a price, and never back-fills a freeze after the reopen", () => {
    expect(
      planKeeperActions([series("TSLA", "frozen", 2)], new Map([["TSLA", null]]), SETTLE + 60)[0],
    ).toMatchObject({ kind: "wait", reason: "no oracle price" });
    expect(
      planKeeperActions(
        [series("TSLA", "open", 2)],
        new Map([["TSLA", px(1n, SETTLE + 1)]]),
        SETTLE + 60,
      )[0],
    ).toMatchObject({ kind: "wait" });
  });

  it("leaves settled series alone", () => {
    expect(
      planKeeperActions(
        [series("SPY", "settled", 3)],
        new Map([["SPY", px(1n, SETTLE + 1)]]),
        SETTLE + 60,
      ),
    ).toEqual([]);
  });
});

it("converts oracle decimals to micro-USD, half up", () => {
  expect(usdToMicro("127.47")).toBe(127_470_000n);
  expect(usdToMicro("268.8349995")).toBe(268_835_000n);
  expect(usdToMicro("60")).toBe(60_000_000n);
});

describe("planPolicyActions", () => {
  const policy = (n: number, strikeBps: number, claimed = false): WithAddress<Policy> => ({
    address: addr(n),
    pool: addr(99),
    series: addr(1),
    buyer: addr(n + 50),
    nonce: BigInt(n),
    notional: 10_000_000_000n,
    strikeBps,
    widthBps: 1000,
    premium: 40_000_000n,
    maxPayout: 1_000_000_000n,
    claimed,
    payout: 0n,
    boughtAt: 0n,
    bump: 255,
  });
  const settled = { ...series("NVDA", "settled", 1), settlementPrice: 108_349_500n }; // -15%

  it("claims winners, expires everything, ignores unsettled series", () => {
    const ps = [policy(2, 1000), policy(3, 2000), policy(4, 500, true)];
    expect(planPolicyActions(settled, ps)).toEqual([
      { policy: addr(2), buyer: addr(52), claim: 500_000_000n, expire: true },
      { policy: addr(3), buyer: addr(53), claim: null, expire: true },
      { policy: addr(4), buyer: addr(54), claim: null, expire: true },
    ]);
    expect(planPolicyActions(series("NVDA", "frozen", 1), ps)).toEqual([]);
  });

  it("refunds premiums on a void series", () => {
    expect(planPolicyActions(series("NVDA", "void", 1), [policy(2, 1000)])[0]?.claim).toBe(
      40_000_000n,
    );
  });
});
