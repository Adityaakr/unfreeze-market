import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import { computeShadow, gapPct, grade, quoteBasis, treasuryShadow, weightedQuantile } from "../src/shadow";
import type { QuoteRow } from "../src/types";

const now = new Date("2026-12-12T21:00:00Z");
const q = (p: Partial<QuoteRow>): QuoteRow => ({
  asset: "NVDA", source: "perp", venue: "v", instrument: "i", coinId: null, priceUsd: 100, multiplier: null,
  weightBasis: null, weightUsd: 1_000_000, volume24hUsd: null, observedAt: new Date(now.getTime() - 60_000),
  stale: false, anomaly: false, extra: null, ...p,
});

describe("weightedQuantile", () => {
  it("returns the price where cumulative weight crosses q", () => {
    const items = [
      { perShare: new Decimal(10), weight: new Decimal(1) },
      { perShare: new Decimal(30), weight: new Decimal(1) },
      { perShare: new Decimal(20), weight: new Decimal(8) },
    ];
    expect(weightedQuantile(items, 0.5)!.toNumber()).toBe(20);
    expect(weightedQuantile(items, 0.1)!.toNumber()).toBe(10);
    expect(weightedQuantile(items, 0.95)!.toNumber()).toBe(30);
    expect(weightedQuantile([], 0.5)).toBeNull();
  });
});

describe("computeShadow", () => {
  it("drops stale perps, thin pools and anomalies, and converts pools per share", () => {
    const s = computeShadow(
      [
        q({ priceUsd: 100 }),
        q({ priceUsd: 101, venue: "b" }),
        q({ priceUsd: 500, observedAt: new Date(now.getTime() - 11 * 60_000) }),
        q({ source: "pool", priceUsd: 100.5 * 1.05, multiplier: 1.05, weightUsd: 5_000_000 }),
        q({ source: "pool", priceUsd: 50, weightUsd: 10_000 }),
        q({ source: "ticker", priceUsd: 1, anomaly: true }),
      ],
      now,
    );
    expect(s.sources).toBe(3);
    expect(s.dropped).toEqual({ perp_stale: 1, pool_thin: 1, anomaly: 1 });
    // pool weight capped at 2M; per-share 100.5
    expect(s.price!.toNumber()).toBeCloseTo(100.5, 6);
    expect(s.grade).toBe("A");
  });

  it("uses the treasury model only when market weight is thin", () => {
    const t = { oraclePrice: new Decimal(2.7), amountPerShare: new Decimal(0.1144), coinNow: new Decimal(60), coinAtFreeze: new Decimal(57.5) };
    const thin = computeShadow([q({ weightUsd: 100_000 })], now, t);
    expect(thin.usedTreasuryModel).toBe(true);
    expect(thin.grade).toBe("B");
    expect(thin.price!.toNumber()).toBeCloseTo(2.7 + 0.1144 * 2.5, 9);
    const deep = computeShadow([q({ weightUsd: 1_000_000 })], now, t);
    expect(deep.usedTreasuryModel).toBe(false);
  });

  it("returns nulls with no usable quotes", () => {
    const s = computeShadow([q({ priceUsd: null })], now);
    expect(s.price).toBeNull();
    expect(s.grade).toBeNull();
  });
});

describe("grade, gap, treasury", () => {
  it("grades by sources, perp presence and band", () => {
    expect(grade(3, true, new Decimal(0.5))).toBe("A");
    expect(grade(3, false, new Decimal(0.5))).toBe("B");
    expect(grade(2, true, new Decimal(2))).toBe("B");
    expect(grade(5, true, new Decimal(4))).toBe("C");
    expect(grade(1, true, new Decimal(0))).toBe("C");
  });
  it("computes gap percent and treasury value", () => {
    expect(gapPct(new Decimal(99), new Decimal(100))!.toNumber()).toBeCloseTo(-1, 12);
    expect(gapPct(null, new Decimal(1))).toBeNull();
    expect(treasuryShadow({ oraclePrice: new Decimal(10), amountPerShare: new Decimal(0.002), coinNow: new Decimal(48000), coinAtFreeze: new Decimal(50000) }).toNumber()).toBe(6);
  });
});

describe("quoteBasis", () => {
  it("detects raw-token quotes against a per-share reference", () => {
    expect(quoteBasis(103.4, 1.114, 92.9)).toBe("raw");
    expect(quoteBasis(127.95, 1.0028, 127.97)).toBe("ui");
    expect(quoteBasis(128.33, 1.0028, 127.97)).toBe("raw");
    expect(quoteBasis(100, 1, 90)).toBe("ui");
    expect(quoteBasis(100, 1.1, null)).toBe("ui");
  });
});
