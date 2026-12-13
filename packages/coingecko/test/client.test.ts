import { describe, expect, it } from "vitest";
import { CoinGeckoHttp, CoinGeckoError, buildQuery, pathLabel } from "../src/client";
import { RateLimiter } from "../src/ratelimit";
import { classify, setCommand, subs } from "../src/ws";

function fakeFetch(
  responses: Array<{ status: number; body?: unknown; headers?: Record<string, string> }>,
) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, headers: init?.headers as Record<string, string> });
    const r = responses.shift() ?? { status: 500 };
    return new Response(r.body === undefined ? "" : JSON.stringify(r.body), {
      status: r.status,
      headers: r.headers,
    });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const noSleep = async () => {};

describe("CoinGeckoHttp", () => {
  it("sends the pro key header and builds the query", async () => {
    const f = fakeFetch([{ status: 200, body: { ok: 1 } }]);
    const http = new CoinGeckoHttp({ apiKey: "k", fetchImpl: f.impl, sleep: noSleep });
    const out = await http.get<{ ok: number }>("/derivatives", {
      rwa_ids: ["nvidia", "tesla"],
      contract_type: "perpetual",
    });
    expect(out.ok).toBe(1);
    expect(f.calls[0]!.url).toBe(
      "https://pro-api.coingecko.com/api/v3/derivatives?rwa_ids=nvidia%2Ctesla&contract_type=perpetual",
    );
    expect(f.calls[0]!.headers["x-cg-pro-api-key"]).toBe("k");
  });

  it("retries 429 and 5xx then succeeds", async () => {
    const f = fakeFetch([{ status: 429 }, { status: 502 }, { status: 200, body: [1] }]);
    const http = new CoinGeckoHttp({ apiKey: "k", fetchImpl: f.impl, sleep: noSleep });
    expect(await http.get("/rwas/list")).toEqual([1]);
    expect(f.calls).toHaveLength(3);
    expect(http.stats.retries).toBe(2);
  });

  it("does not retry a 404", async () => {
    const f = fakeFetch([{ status: 404, body: { error: "x" } }, { status: 200 }]);
    const http = new CoinGeckoHttp({ apiKey: "k", fetchImpl: f.impl, sleep: noSleep });
    await expect(http.get("/public_treasury/nope")).rejects.toBeInstanceOf(CoinGeckoError);
    expect(f.calls).toHaveLength(1);
    expect(http.stats.failed).toBe(1);
  });

  it("gives up after maxRetries", async () => {
    const f = fakeFetch([{ status: 500 }, { status: 500 }, { status: 500 }]);
    const http = new CoinGeckoHttp({
      apiKey: "k",
      fetchImpl: f.impl,
      sleep: noSleep,
      maxRetries: 2,
    });
    await expect(http.get("/rwas/list")).rejects.toThrow(/500/);
    expect(f.calls).toHaveLength(3);
  });

  it("refuses to run without a key", () => {
    expect(() => new CoinGeckoHttp({ apiKey: "" })).toThrow();
  });
});

describe("helpers", () => {
  it("buildQuery skips empty values", () => {
    expect(buildQuery({ a: 1, b: undefined, c: null, d: true })).toBe("?a=1&d=true");
    expect(buildQuery({})).toBe("");
  });
  it("pathLabel collapses ids", () => {
    expect(pathLabel("/rwas/nvidia/tickers")).toBe("/rwas/:id/tickers");
    expect(pathLabel("/rwas/list")).toBe("/rwas/list");
    expect(pathLabel("/onchain/networks/solana/tokens/Xs1/pools")).toBe(
      "/onchain/networks/solana/tokens/:id/pools",
    );
    expect(pathLabel("/public_treasury/strategy")).toBe("/public_treasury/:id");
  });
});

describe("RateLimiter", () => {
  it("never starts more than limit requests per window", async () => {
    let t = 0;
    const lim = new RateLimiter(
      3,
      1000,
      () => t,
      async (ms) => {
        t += ms;
      },
    );
    const starts: number[] = [];
    for (let i = 0; i < 7; i++) {
      await lim.acquire();
      starts.push(t);
    }
    expect(starts).toEqual([0, 0, 0, 1000, 1000, 1000, 2000]);
  });
});

describe("ws protocol", () => {
  it("builds set_tokens and set_pools messages", () => {
    const m = JSON.parse(setCommand(subs.tokenPrice("solana", ["Xs1"])));
    expect(m.command).toBe("message");
    expect(JSON.parse(m.identifier)).toEqual({ channel: "OnchainSimpleTokenPrice" });
    expect(JSON.parse(m.data)).toEqual({
      "network_id:token_addresses": ["solana:Xs1"],
      action: "set_tokens",
    });
    const o = JSON.parse(JSON.parse(setCommand(subs.ohlcv("solana", ["P1"]))).data);
    expect(o).toEqual({
      "network_id:pool_addresses": ["solana:P1"],
      interval: "1m",
      token: "base",
      action: "set_pools",
    });
  });
  it("classifies channel payloads", () => {
    expect(classify({ c: "G1", ta: "x", p: 1, t: 1 })?.["c" as never]).toBe("G1");
    expect(classify({ ch: "G3", c: 2 })).not.toBeNull();
    expect(classify({ type: "ping" })).toBeNull();
  });
});
