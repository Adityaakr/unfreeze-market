import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  buildForecast,
  canonicalJson,
  currentOrNextFreeze,
  firstPrint,
  forecastCutoff,
  forecastCutoffT2,
  forecastRevealAt,
  forecastRevealAtT2,
  forecastShadow,
  publicForecast,
  reconcileForecast,
  reconcileLoans,
  scoringPrint,
  type ForecastInput,
  type RecorderQuote,
} from "../src";

const MIN = "2026-12-14T00:15:00.000Z";
const CUT = Date.parse(MIN) / 1000;

const perp = (venue: string, price: string, oi: string): RecorderQuote => ({
  source: "perp",
  venue,
  instrument: "NVDA-PERP",
  price_usd: price,
  multiplier: null,
  weight_usd: oi,
  observed_at: "2026-12-14T00:14:30.000Z",
  stale: false,
  anomaly: false,
});
const pool = (id: string, price: string, reserve: string, mult = "1"): RecorderQuote => ({
  source: "pool",
  venue: "raydium",
  instrument: id,
  price_usd: price,
  multiplier: mult,
  weight_usd: reserve,
  observed_at: "2026-12-14T00:10:00.000Z",
  stale: false,
  anomaly: false,
});

function input(over: Partial<ForecastInput> = {}): ForecastInput {
  return {
    window: {
      lastTradingDay: "2026-12-11",
      freezeStart: Date.parse("2026-12-12T01:00:00Z") / 1000,
      t1: Date.parse("2026-12-14T02:00:00Z") / 1000,
      t2: Date.parse("2026-12-14T14:30:00Z") / 1000,
    },
    cutoff: CUT,
    quotes: {
      NVDA: {
        minute: MIN,
        rows: [
          perp("a", "120.00", "30000000"),
          perp("b", "120.20", "30000000"),
          pool("p1", "120.10", "3000000"),
          // A raw-basis pool: 1.1 x share price with multiplier 1.1.
          pool("p2", "132.11", "1000000", "1.1"),
        ],
      },
    },
    recorderShadow: {},
    oracles: [
      {
        asset: "NVDA",
        protocol: "jupiter",
        market: "jupiter-lend",
        account: "J1",
        symbol: "NVDAx",
        price: "128.00",
        multiplier: "1",
        minute: MIN,
      },
      {
        asset: "NVDA",
        protocol: "kamino",
        market: "K1",
        account: "R1",
        symbol: "NVDAx",
        price: "127.50",
        multiplier: "1",
        minute: MIN,
      },
    ],
    loans: [
      {
        // H_now = 1100/1000 = 1.1; all NVDAx collateral at Jupiter: x 120.1/128 -> ~1.032.
        protocol: "jupiter",
        market: "V1",
        account: "jup:1",
        owner: null,
        minute: "2026-12-14T00:10:00.000Z",
        collateral: [{ symbol: "NVDAx", valueUsd: "1500" }],
        debt: [{ symbol: "USDC", valueUsd: "1000" }],
        debt_value_usd: "1000",
        bf_adjusted_debt_usd: "1000",
        liquidation_borrow_usd: "1100",
      },
      {
        // Kamino, H_now 1.03 -> below 1 at the forecast.
        protocol: "kamino",
        market: "K1",
        account: "kam:1",
        owner: "W1",
        minute: "2026-12-14T00:06:00.000Z",
        collateral: [{ symbol: "NVDAx", asset: "NVDA", market_value_usd: "2000" }],
        debt: [{ symbol: "USDC", market_value_usd: "1000" }],
        debt_value_usd: "1000",
        bf_adjusted_debt_usd: "1000",
        liquidation_borrow_usd: "1030",
      },
      {
        // Safe loan: not listed.
        protocol: "kamino",
        market: "K1",
        account: "kam:2",
        owner: "W2",
        minute: "2026-12-14T00:06:00.000Z",
        collateral: [{ symbol: "NVDAx", asset: "NVDA", market_value_usd: "5000" }],
        debt: [{ symbol: "USDC", market_value_usd: "1000" }],
        debt_value_usd: "1000",
        bf_adjusted_debt_usd: "1000",
        liquidation_borrow_usd: "3500",
      },
      {
        // No stock: ignored.
        protocol: "kamino",
        market: "K1",
        account: "kam:3",
        owner: "W3",
        minute: "2026-12-14T00:06:00.000Z",
        collateral: [{ symbol: "SOL", market_value_usd: "5000" }],
        debt: [{ symbol: "USDC", market_value_usd: "1000" }],
        debt_value_usd: "1000",
        bf_adjusted_debt_usd: "1000",
        liquidation_borrow_usd: "1010",
      },
    ],
    marketNames: { K1: "Kamino xStocks" },
    source: { recorder: "https://recorder.example" },
    ...over,
  };
}

describe("cut-off and reveal", () => {
  it("freezes at 19:15 ET and reveals at 21:30 ET the day before the reopen", () => {
    const w = currentOrNextFreeze(Date.parse("2026-12-13T08:00:00Z") / 1000);
    expect(new Date(forecastCutoff(w) * 1000).toISOString()).toBe("2026-12-14T00:15:00.000Z");
    expect(new Date(forecastRevealAt(w) * 1000).toISOString()).toBe("2026-12-14T02:30:00.000Z");
  });
});

describe("the Kamino call (T2)", () => {
  const t2 = Date.parse("2026-12-14T14:30:00Z") / 1000;

  it("locks at 09:00 ET on the reopening day and reveals after the 10:00 ET score", () => {
    const w = currentOrNextFreeze(Date.parse("2026-12-13T08:00:00Z") / 1000);
    expect(new Date(forecastCutoffT2(w) * 1000).toISOString()).toBe("2026-12-14T14:00:00.000Z");
    expect(new Date(forecastRevealAtT2(w) * 1000).toISOString()).toBe("2026-12-14T15:05:00.000Z");
    // A long weekend reopens on Tuesday (Martin Luther King Jr. Day, Mon 18 Jan 2027).
    const mlk = currentOrNextFreeze(Date.parse("2027-01-17T12:00:00Z") / 1000);
    expect(new Date(forecastCutoffT2(mlk) * 1000).toISOString()).toBe("2027-01-19T14:00:00.000Z");
  });

  it("keeps Kamino only and seals its scoring rule; the Sunday file is unchanged", () => {
    const f = buildForecast(input({ checkpoint: "T2" }));
    expect(f.checkpoint).toBe("T2");
    expect(f.stocks[0]!.oracles.map((o) => o.protocol)).toEqual(["kamino"]);
    expect(f.loans.every((l) => l.protocol === "kamino")).toBe(true);
    expect(f.method.scoring).toMatch(/10:00 ET/);
    const sunday = buildForecast(input({ checkpoint: "T1" }));
    expect(canonicalJson(sunday)).toBe(canonicalJson(buildForecast(input())));
    expect("checkpoint" in sunday).toBe(false);
    expect("scoring" in sunday.method).toBe(false);
  });

  it("scores the 10:00 ET reading, not the first drift, and leaves a recorder gap unscored", () => {
    const series = [
      { at: "2026-12-14T14:28:00Z", price: "127.48" },
      { at: "2026-12-14T14:45:00Z", price: "128.90" },
      { at: "2026-12-14T14:58:00Z", price: "128.10" },
      { at: "2026-12-14T15:01:00Z", price: "129.50" },
    ];
    expect(scoringPrint(series, t2)).toEqual(series[2]);
    expect(scoringPrint(series.slice(0, 2), t2)).toBeNull();
    // An oracle that never moved is still scored, at its frozen price.
    const still = [{ at: "2026-12-14T15:00:00Z", price: "127.47" }];
    expect(scoringPrint(still, t2)).toEqual(still[0]);
  });
});

describe("canonicalJson", () => {
  it("sorts keys, drops undefined and has no whitespace", () => {
    expect(canonicalJson({ b: 1, a: [true, null, "x"], c: undefined, d: { z: "1", y: 2 } })).toBe(
      '{"a":[true,null,"x"],"b":1,"d":{"y":2,"z":"1"}}',
    );
    expect(() => canonicalJson({ a: Number.NaN })).toThrow();
  });

  it("is stable across key order", () => {
    expect(canonicalJson({ x: 1, y: { b: 2, a: 1 } })).toBe(
      canonicalJson({ y: { a: 1, b: 2 }, x: 1 }),
    );
  });
});

describe("forecastShadow", () => {
  it("reads a raw pool by its multiplier and grades the call", () => {
    const f = forecastShadow(input().quotes.NVDA, undefined, CUT)!;
    expect(f.method).toBe("engine");
    expect(Number(f.price)).toBeGreaterThan(119.9);
    expect(Number(f.price)).toBeLessThan(120.25);
    expect(f.grade).toBe("A");
    expect(f.sources).toBe(4);
    expect(f.top[0]!.source).toBe("perp");
  });

  it("falls back to recorder-v1 when no quote survives", () => {
    const f = forecastShadow(
      { minute: MIN, rows: [] },
      {
        asset: "GLXY",
        minute: MIN,
        price: "9.19",
        band_low: "9.10",
        band_high: "9.30",
        grade: "B",
        sources: 2,
      },
      CUT,
    )!;
    expect(f.method).toBe("recorder-v1");
    expect(f.price).toBe("9.1900");
  });
});

describe("buildForecast", () => {
  const file = buildForecast(input());

  it("tables each stock against each market's frozen price", () => {
    expect(file.stocks).toHaveLength(1);
    const s = file.stocks[0]!;
    expect(s.noCall).toBeNull();
    expect(s.oracles.map((o) => [o.protocol, o.printsAt])).toEqual([
      ["jupiter", "T1"],
      ["kamino", "T2"],
    ]);
    expect(Number(s.oracles[0]!.expectedStep)).toBeCloseTo(Number(s.forecast.price) / 128 - 1, 5);
    expect(file.cutoff).toBe("2026-12-14T00:15:00Z");
    expect(file.window.t1).toBe("2026-12-14T02:00:00Z");
  });

  it("lists the loans the forecast hurts, worst first", () => {
    expect(file.loans.map((l) => [l.account, l.verdict])).toEqual([
      ["kam:1", "liquidatable"],
      ["jup:1", "watch"],
    ]);
    const k = file.loans[0]!;
    expect(Number(k.healthForecast)).toBeCloseTo(
      1.03 * (Number(file.stocks[0]!.forecast.price) / 127.5),
      3,
    );
    expect(Number(k.healthBandLow)).toBeLessThanOrEqual(Number(k.healthForecast));
    expect(file.loanSummary.loansRead).toBe(3);
    expect(file.loanSummary.liquidatable).toBe(1);
    expect(file.loanSummary.snapshot).toEqual({
      jupiter: "2026-12-14T00:10:00.000Z",
      kamino: "2026-12-14T00:06:00.000Z",
    });
  });

  it("hashes the same inputs to the same bytes", () => {
    const h = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
    expect(h(canonicalJson(buildForecast(input())))).toBe(h(canonicalJson(file)));
    expect(publicForecast(file).loans).toBeNull();
    expect(publicForecast(file).stocks).toEqual(file.stocks);
  });

  it("makes no call on grade C or a unit mismatch", () => {
    const f = buildForecast(
      input({
        oracles: input().oracles.map((o) => ({ ...o, price: "500" })),
      }),
    );
    expect(f.stocks[0]!.noCall).toMatch(/unit mismatch/);
    expect(f.loans).toHaveLength(0);
  });
});

describe("reconciliation", () => {
  it("finds the first print and scores forecast against frozen", () => {
    const series = [
      { at: "2026-12-14T01:59:00Z", price: "128.00" },
      { at: "2026-12-14T02:00:00Z", price: "128.00" },
      { at: "2026-12-14T02:01:00Z", price: "120.30" },
    ];
    const t1 = Date.parse("2026-12-14T02:00:00Z") / 1000;
    expect(firstPrint(series, "128.00", t1 - 300)).toEqual(series[2]);
    expect(firstPrint(series.slice(0, 2), "128.00", t1 - 300)).toBeNull();

    const file = buildForecast(input());
    const r = reconcileForecast(file, [
      {
        asset: "NVDA",
        protocol: "jupiter",
        market: "jupiter-lend",
        price: "120.30",
        at: series[2]!.at,
      },
    ]);
    expect(r.printed).toBe(1);
    expect(r.called).toBe(1);
    expect(r.forecastCloser).toBe(1);
    const row = r.rows.find((x) => x.protocol === "jupiter")!;
    expect(Number(row.frozenError)).toBeCloseTo(128 / 120.3 - 1, 5);
    expect(Math.abs(Number(row.forecastError))).toBeLessThan(0.003);
    expect(r.rows.find((x) => x.protocol === "kamino")!.print).toBeNull();

    const out = reconcileLoans(file, [
      {
        asset: "NVDA",
        protocol: "jupiter",
        market: "jupiter-lend",
        price: "120.30",
        at: series[2]!.at,
      },
    ]);
    const jup = out.find((x) => x.account === "jup:1")!;
    expect(Number(jup.healthAtPrint)).toBeCloseTo(1.1 * (120.3 / 128), 4);
    expect(jup.belowOneAtPrint).toBe(false);
    // Kamino has not printed yet.
    expect(out.find((x) => x.account === "kam:1")!.healthAtPrint).toBeNull();
  });
});
