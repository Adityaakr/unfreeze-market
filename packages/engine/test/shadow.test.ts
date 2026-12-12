import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  computeShadowPrice,
  D,
  dropReason,
  gapVsOracle,
  gradeShadow,
  isOffSolanaTicker,
  quoteWeight,
  tickerDepthUsd,
  treasuryNav,
  treasuryShadowValue,
  treasurySensitivity,
  weightedMedian,
  weightedPercentile,
  type Quote,
} from "../src";

const NOW = 1_797_108_650;
const q = (over: Partial<Quote> & Pick<Quote, "source" | "price">): Quote => ({
  id: `${over.source}-${String(over.price)}`,
  liquidityUsd: "1000000",
  lastTradeAt: NOW - 30,
  ...over,
});
const wq = (price: string, weight: string) => ({ price: new D(price), weight: new D(weight) });

describe("weights and filters", () => {
  it("caps pool reserves at $2M and perp OI at $20M", () => {
    expect(quoteWeight(q({ source: "pool", price: "1", liquidityUsd: "2359758" })).toString()).toBe(
      "2000000",
    );
    expect(
      quoteWeight(q({ source: "perp", price: "1", liquidityUsd: "533436089" })).toString(),
    ).toBe("20000000");
    expect(
      quoteWeight(q({ source: "ticker", price: "1", liquidityUsd: "90043.5" })).toString(),
    ).toBe("90043.5");
    expect(quoteWeight(q({ source: "perp", price: "1", liquidityUsd: null })).toString()).toBe("0");
  });

  it("drops stale, anomalous, thin and bad quotes", () => {
    expect(dropReason(q({ source: "perp", price: "1", lastTradeAt: NOW - 601 }), NOW)).toBe(
      "stale",
    );
    expect(dropReason(q({ source: "perp", price: "1", lastTradeAt: NOW - 600 }), NOW)).toBeNull();
    expect(dropReason(q({ source: "pool", price: "1", lastTradeAt: NOW - 1799 }), NOW)).toBeNull();
    expect(dropReason(q({ source: "pool", price: "1", lastTradeAt: NOW - 1801 }), NOW)).toBe(
      "stale",
    );
    expect(dropReason(q({ source: "pool", price: "1", liquidityUsd: "24999" }), NOW)).toBe(
      "min-reserve",
    );
    expect(dropReason(q({ source: "ticker", price: "1", anomalous: true }), NOW)).toBe("anomalous");
    expect(dropReason(q({ source: "ticker", price: "1", stale: true }), NOW)).toBe("stale");
    expect(dropReason(q({ source: "ticker", price: "0" }), NOW)).toBe("bad-price");
    expect(dropReason(q({ source: "perp", price: "1", lastTradeAt: null }), NOW)).toBe("stale");
    expect(dropReason(q({ source: "perp", price: "1", liquidityUsd: null }), NOW)).toBe(
      "no-weight",
    );
  });
});

describe("weighted percentiles", () => {
  it("averages two equal weights and follows the heavy side", () => {
    expect(weightedMedian([wq("100", "1"), wq("102", "1")]).toString()).toBe("101");
    expect(weightedMedian([wq("100", "9"), wq("110", "1")]).toFixed(4)).toBe("100.0000");
    expect(weightedMedian([wq("100", "1"), wq("101", "1"), wq("150", "1")]).toString()).toBe("101");
  });

  it("clamps the tails and interpolates the band", () => {
    const qs = [wq("100", "1"), wq("101", "1"), wq("102", "1"), wq("103", "1")];
    expect(weightedPercentile(qs, "0.1").toString()).toBe("100");
    expect(weightedPercentile(qs, "0.9").toString()).toBe("103");
    expect(weightedPercentile(qs, "0.25").toString()).toBe("100.5");
    expect(() => weightedPercentile([], "0.5")).toThrow();
  });

  it("ignores one thin outlier", () => {
    const qs = [wq("128", "20000000"), wq("128.1", "2000000"), wq("140", "30000")];
    expect(weightedMedian(qs).toFixed(2)).toBe("128.00");
  });
});

describe("grade", () => {
  it("follows the spec's rules", () => {
    expect(gradeShadow(3, true, "0.009", false)).toBe("A");
    expect(gradeShadow(3, false, "0.009", false)).toBe("B");
    expect(gradeShadow(3, true, "0.01", false)).toBe("B");
    expect(gradeShadow(2, false, "0.03", false)).toBe("B");
    expect(gradeShadow(2, true, "0.031", false)).toBe("C");
    expect(gradeShadow(1, true, "0", false)).toBe("C");
    expect(gradeShadow(5, true, "0.001", true)).toBe("B");
  });
});

describe("computeShadowPrice", () => {
  it("returns null with no live quotes", () => {
    expect(
      computeShadowPrice({
        quotes: [q({ source: "perp", price: "1", lastTradeAt: 0 })],
        nowSec: NOW,
      }),
    ).toBeNull();
  });

  it("converts raw-basis quotes and reports the mix", () => {
    const r = computeShadowPrice({
      nowSec: NOW,
      quotes: [
        q({ source: "perp", price: "128", liquidityUsd: "30000000" }),
        q({
          source: "pool",
          price: "128.36",
          basis: "raw",
          multiplier: "1.0028125",
          liquidityUsd: "2000000",
        }),
        q({ source: "ticker", price: "128.2", liquidityUsd: "500000" }),
      ],
    })!;
    expect(r.used[1]!.price.toFixed(2)).toBe("128.00");
    expect(r.sourceCount).toBe(3);
    expect(r.grade).toBe("A");
    expect(r.price.toFixed(2)).toBe("128.00");
    expect(r.sourceMix.perp.toFixed(4)).toBe("0.8889"); // 20M / 22.5M
    expect(r.usesTreasuryModel).toBe(false);
    expect(r.asOf).toBe(NOW - 30);
  });

  it("brings in the treasury model only under $250k of market weight", () => {
    const thin = computeShadowPrice({
      nowSec: NOW,
      quotes: [q({ source: "pool", price: "2.81", liquidityUsd: "40840" })],
      treasuryValue: "2.60",
    })!;
    expect(thin.usesTreasuryModel).toBe(true);
    expect(thin.used.find((u) => u.source === "treasury")!.weight.toString()).toBe("209160");
    // The model carries 84% of the weight, so it sets the median; the pool sets the top of the band.
    expect(thin.price.toString()).toBe("2.6");
    expect(thin.bandHigh.toString()).toBe("2.81");
    expect(thin.grade).not.toBe("A");

    const deep = computeShadowPrice({
      nowSec: NOW,
      quotes: [q({ source: "perp", price: "2.70", liquidityUsd: "10000000" })],
      treasuryValue: "2.60",
    })!;
    expect(deep.usesTreasuryModel).toBe(false);
  });

  it("prices NVDA from the recorded freeze snapshot", () => {
    const fx = JSON.parse(
      readFileSync(new URL("./fixtures/nvda-2026-12-12.json", import.meta.url), "utf8"),
    ) as {
      nowSec: number;
      perpIndexMedian: string;
      quotes: Quote[];
    };
    const r = computeShadowPrice({ quotes: fx.quotes, nowSec: fx.nowSec })!;
    // Within 0.25% of the perp index median and a tight band: grade A.
    expect(r.price.div(fx.perpIndexMedian).minus(1).abs().toNumber()).toBeLessThan(0.0025);
    expect(r.grade).toBe("A");
    expect(r.bandWidth.toNumber()).toBeLessThan(0.01);
    expect(r.sourceCount).toBeGreaterThan(50);
    expect(r.dropped.some((d) => d.reason === "stale")).toBe(true);
    expect(r.dropped.some((d) => d.reason === "min-reserve")).toBe(true);
    expect(r.bandLow.lte(r.price) && r.price.lte(r.bandHigh)).toBe(true);
  });
});

describe("gap and treasury model", () => {
  it("computes the gap in the same unit", () => {
    expect(gapVsOracle("120", "128").toFixed(4)).toBe("-0.0625");
    expect(() => gapVsOracle("1", "0")).toThrow();
  });

  // Forward Industries on 2026-12-12: 0.11440154672958448 SOL per share.
  const fwdi = [
    {
      coinId: "solana",
      amountPerShare: "0.11440154672958448",
      priceAtFreeze: "60",
      priceNow: "57.52",
    },
  ];

  it("scales the frozen price by the move in coins per share", () => {
    expect(treasuryShadowValue("2.80", fwdi).toFixed(6)).toBe((2.8 * (57.52 / 60)).toFixed(6));
    const two = [
      { coinId: "bitcoin", amountPerShare: "0.001", priceAtFreeze: "50000", priceNow: "45000" },
      { coinId: "solana", amountPerShare: "1", priceAtFreeze: "50", priceNow: "60" },
    ];
    expect(treasuryShadowValue("100", two).toFixed(4)).toBe("105.0000"); // (45+60)/(50+50)
    expect(() => treasuryShadowValue("1", [])).toThrow();
  });

  it("shows a leverage sensitivity and NAV", () => {
    const s = treasurySensitivity("2.80", fwdi);
    expect(s.map((x) => x.beta.toString())).toEqual(["0.5", "1", "1.5", "2"]);
    expect(s[1]!.value.toFixed(6)).toBe(treasuryShadowValue("2.80", fwdi).toFixed(6));
    expect(s[3]!.value.lt(s[1]!.value)).toBe(true);
    const n = treasuryNav("2.70", fwdi);
    expect(n.navPerShare.toFixed(4)).toBe("6.5804");
    expect(n.mNav.toFixed(2)).toBe("0.41");
  });

  it("separates Solana tickers and averages depth", () => {
    const mints = ["Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh"];
    expect(isOffSolanaTicker("XSC9QVGR1EFVDFGLRVSMKZV3QI45LTBJEUKSPMX9QEH", mints)).toBe(false);
    expect(isOffSolanaTicker("0X02FCA66C1D1AFB4E2A7884261EB00F63598A7436", mints)).toBe(true);
    expect(tickerDepthUsd("100", "200")!.toString()).toBe("150");
    expect(tickerDepthUsd(null, "200")!.toString()).toBe("200");
    expect(tickerDepthUsd(undefined, null)).toBeNull();
  });
});
