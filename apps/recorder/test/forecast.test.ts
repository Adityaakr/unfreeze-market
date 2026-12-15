import { describe, expect, it } from "vitest";
import { buildForecast, canonicalJson } from "@unfreeze/engine";
import type { Db } from "../src/db";
import {
  dueForecast,
  forecastView,
  reconcileStored,
  sha256Hex,
  type StoredForecast,
} from "../src/forecast";

const body = canonicalJson({
  kind: "unfreeze-forecast",
  stocks: [{ asset: "NVDA" }],
  loans: [{ account: "x" }],
});
const stored: StoredForecast = {
  checkpoint: "T1",
  cutoff: new Date("2026-12-14T00:15:00Z"),
  t1: new Date("2026-12-14T02:00:00Z"),
  t2: new Date("2026-12-14T14:30:00Z"),
  reveal_at: new Date("2026-12-14T02:30:00Z"),
  sha256: sha256Hex(body),
  body,
  created_at: new Date("2026-12-14T00:15:40Z"),
};

describe("forecast view", () => {
  it("withholds the per-loan rows until the reveal", () => {
    const before = forecastView(stored, new Date("2026-12-14T01:00:00Z"));
    expect(before.revealed).toBe(false);
    expect(before.file.loans).toBeNull();
    expect(before.raw).toBeNull();
    expect(before.sha256).toBe(sha256Hex(body));
    const after = forecastView(stored, new Date("2026-12-14T02:31:00Z"));
    expect(after.revealed).toBe(true);
    expect(after.file.loans).toEqual([{ account: "x" }]);
    expect(after.raw).toContain("/api/forecast/raw?cutoff=2026-12-14T00:15:00.000Z");
  });
});

describe("which call is due", () => {
  const due = (iso: string) => {
    const d = dueForecast(Date.parse(iso) / 1000);
    return d && [d.checkpoint, new Date(d.cutoff * 1000).toISOString()];
  };
  it("makes the Sunday call before T1, the Kamino call from 09:00 ET to the open, nothing else", () => {
    expect(due("2026-12-21T00:14:59Z")).toBeNull();
    expect(due("2026-12-21T00:15:00Z")).toEqual(["T1", "2026-12-21T00:15:00.000Z"]);
    expect(due("2026-12-21T01:00:00Z")).toBeNull();
    expect(due("2026-12-21T13:59:59Z")).toBeNull();
    expect(due("2026-12-21T14:00:00Z")).toEqual(["T2", "2026-12-21T14:00:00.000Z"]);
    expect(due("2026-12-21T14:30:00Z")).toBeNull();
  });
});

describe("scoring the Kamino call", () => {
  const sec = (iso: string) => Date.parse(iso) / 1000;
  const file = buildForecast({
    checkpoint: "T2",
    window: {
      lastTradingDay: "2026-12-18",
      freezeStart: sec("2026-12-19T01:00:00Z"),
      t1: sec("2026-12-21T01:00:00Z"),
      t2: sec("2026-12-21T14:30:00Z"),
    },
    cutoff: sec("2026-12-21T14:00:00Z"),
    quotes: {},
    recorderShadow: {
      NVDA: {
        asset: "NVDA",
        minute: "2026-12-21T14:00:00.000Z",
        price: "130",
        band_low: "129",
        band_high: "131",
        grade: "A",
        sources: 9,
      },
    },
    oracles: [
      {
        asset: "NVDA",
        protocol: "kamino",
        market: "K1",
        account: "R1",
        symbol: "NVDAx",
        price: "256",
        multiplier: "2",
        minute: "2026-12-21T14:00:00.000Z",
      },
    ],
    loans: [],
    source: {},
  });
  const t2Body = canonicalJson(file);
  const f: StoredForecast = {
    checkpoint: "T2",
    cutoff: new Date("2026-12-21T14:00:00Z"),
    t1: new Date("2026-12-21T01:00:00Z"),
    t2: new Date("2026-12-21T14:30:00Z"),
    reveal_at: new Date("2026-12-21T15:05:00Z"),
    sha256: sha256Hex(t2Body),
    body: t2Body,
    created_at: new Date("2026-12-21T14:00:20Z"),
  };
  // Raw-token prices at multiplier 2: a pre-open drift, then the open, then later trading.
  const rows = [
    { minute: new Date("2026-12-21T14:20:00Z"), price: "256.1" },
    { minute: new Date("2026-12-21T15:00:00Z"), price: "261" },
    { minute: new Date("2026-12-21T15:05:00Z"), price: "270" },
  ];
  const db = { query: async () => ({ rows }) } as unknown as Db;

  it("waits for 10:00 ET, then scores that reading per share", async () => {
    const early = await reconcileStored(db, f, new Date("2026-12-21T14:45:00Z"));
    expect(early.prints).toEqual([]);
    const r = await reconcileStored(db, f, new Date("2026-12-21T15:06:00Z"));
    expect(r.checkpoint).toBe("T2");
    expect(r.prints).toMatchObject([{ price: "130.5", at: "2026-12-21T15:00:00.000Z" }]);
    expect(r.summary.forecastCloser).toBe(1);
  });
});
