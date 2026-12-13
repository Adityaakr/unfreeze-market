import { describe, expect, it } from "vitest";
import { CoinGecko } from "../src/endpoints";
import { CATALOG, BUDGET } from "../src/catalog";
import { pathLabel } from "../src/client";

const BASE = "https://pro-api.coingecko.com/api/v3";
const MINT = "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB";

/** A client whose fetch records the URL and answers with `body`. */
function client(body: unknown = {}) {
  const urls: string[] = [];
  const keys: string[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    urls.push(url);
    keys.push((init?.headers as Record<string, string>)["x-cg-pro-api-key"] ?? "");
    return new Response(JSON.stringify(body), { status: 200 });
  }) as unknown as typeof fetch;
  const cg = new CoinGecko({ apiKey: "test-key", fetchImpl, sleep: async () => {} });
  return { cg, urls, keys };
}

type Case = {
  name: string;
  call: (cg: CoinGecko) => Promise<unknown>;
  url: string;
  body?: unknown;
  check?: (out: unknown) => void;
};

const CASES: Case[] = [
  {
    name: "rwa with tokens, tokenized and perps market data",
    call: (cg) => cg.rwa("tesla"),
    url: `${BASE}/rwas/tesla?tokens=true&tokenized_market_data=true&perps_market_data=true`,
    body: { id: "tesla", tokens: [{ id: "tesla-xstock", platforms: { solana: MINT } }] },
    check: (o) =>
      expect(
        (o as { tokens: { platforms: { solana: string } }[] }).tokens[0]!.platforms.solana,
      ).toBe(MINT),
  },
  {
    name: "rwas markets by ids with sparkline",
    call: (cg) =>
      cg.rwasMarkets({
        ids: ["tesla", "nvidia"],
        sparkline: true,
        priceChangePercentage: ["24h", "7d"],
      }),
    url: `${BASE}/rwas/markets?ids=tesla%2Cnvidia&sparkline=true&price_change_percentage=24h%2C7d`,
    body: [
      {
        id: "tesla",
        tokenized_market_data: { current_price: 352.7, sparkline_in_7d: { price: [1, 2] } },
      },
    ],
  },
  {
    name: "rwa tickers with depth",
    call: (cg) => cg.rwaTickers("tesla"),
    url: `${BASE}/rwas/tesla/tickers?depth=true`,
  },
  {
    name: "rwa market chart",
    call: (cg) => cg.rwaMarketChart("tesla", { days: 7 }),
    url: `${BASE}/rwas/tesla/market_chart?vs_currency=usd&days=7`,
    body: { tokenized_prices: [[1, 2]] },
    check: (o) => expect((o as { tokenized_prices: number[][] }).tokenized_prices).toHaveLength(1),
  },
  {
    name: "equity perps by rwa id",
    call: (cg) => cg.derivatives({ rwaIds: ["tesla"] }),
    url: `${BASE}/derivatives?rwa_ids=tesla&contract_type=perpetual`,
  },
  {
    name: "token pools",
    call: (cg) => cg.tokenPools("solana", MINT),
    url: `${BASE}/onchain/networks/solana/tokens/${MINT}/pools`,
  },
  {
    name: "pool minute ohlcv aggregated",
    call: (cg) =>
      cg.poolOhlcv("solana", "POOL", "minute", {
        aggregate: 15,
        limit: 400,
        beforeTimestamp: 1797142000,
      }),
    url: `${BASE}/onchain/networks/solana/pools/POOL/ohlcv/minute?aggregate=15&before_timestamp=1797142000&limit=400`,
  },
  {
    name: "token trades",
    call: (cg) => cg.tokenTrades("solana", MINT, { minVolumeUsd: 100 }),
    url: `${BASE}/onchain/networks/solana/tokens/${MINT}/trades?trade_volume_in_usd_greater_than=100`,
  },
  {
    name: "token with top pools",
    call: (cg) => cg.onchainToken("solana", MINT, { includeTopPools: true }),
    url: `${BASE}/onchain/networks/solana/tokens/${MINT}?include=top_pools`,
  },
  {
    name: "token info",
    call: (cg) => cg.onchainTokenInfo("solana", MINT),
    url: `${BASE}/onchain/networks/solana/tokens/${MINT}/info`,
  },
  {
    name: "tokens multi",
    call: (cg) => cg.onchainTokensMulti("solana", [MINT, "EPj"]),
    url: `${BASE}/onchain/networks/solana/tokens/multi/${MINT},EPj`,
  },
  {
    name: "top holders",
    call: (cg) => cg.tokenTopHolders("solana", MINT, { holders: 20 }),
    url: `${BASE}/onchain/networks/solana/tokens/${MINT}/top_holders?holders=20`,
  },
  {
    name: "onchain token price with every include flag",
    call: (cg) => cg.onchainTokenPrice("solana", [MINT]),
    url: `${BASE}/onchain/simple/networks/solana/token_price/${MINT}?include_market_cap=true&include_24hr_vol=true&include_24hr_price_change=true&include_total_reserve_in_usd=true&include_last_trade_timestamp=true`,
  },
  {
    name: "public treasury",
    call: (cg) => cg.publicTreasury("strategy"),
    url: `${BASE}/public_treasury/strategy`,
  },
  {
    name: "simple price",
    call: (cg) => cg.simplePrice(["bitcoin", "solana"]),
    url: `${BASE}/simple/price?ids=bitcoin%2Csolana&vs_currencies=usd&include_last_updated_at=true&precision=full`,
  },
  {
    name: "coin market chart",
    call: (cg) => cg.coinMarketChart("tesla-xstock", { days: 7 }),
    url: `${BASE}/coins/tesla-xstock/market_chart?vs_currency=usd&days=7`,
  },
  {
    name: "coin without tickers or social data",
    call: (cg) => cg.coin("tesla-xstock"),
    url: `${BASE}/coins/tesla-xstock?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false&sparkline=false`,
  },
  {
    name: "coins markets by category",
    call: (cg) => cg.coinsMarkets({ category: "xstocks-ecosystem", perPage: 50, sparkline: true }),
    url: `${BASE}/coins/markets?vs_currency=usd&category=xstocks-ecosystem&order=market_cap_desc&per_page=50&sparkline=true`,
  },
  { name: "categories", call: (cg) => cg.categories(), url: `${BASE}/coins/categories` },
  { name: "global", call: (cg) => cg.global(), url: `${BASE}/global` },
  { name: "trending", call: (cg) => cg.trending(), url: `${BASE}/search/trending` },
  {
    name: "news for one coin",
    call: (cg) => cg.news({ coinId: "tesla-xstock", perPage: 5 }),
    url: `${BASE}/news?coin_id=tesla-xstock&per_page=5`,
  },
  { name: "key usage", call: (cg) => cg.key(), url: `${BASE}/key` },
];

describe("endpoint adapters", () => {
  for (const c of CASES) {
    it(c.name, async () => {
      const { cg, urls, keys } = client(c.body ?? {});
      const out = await c.call(cg);
      expect(urls).toEqual([c.url]);
      expect(keys[0]).toBe("test-key");
      c.check?.(out);
    });
  }

  it("skips the network for empty multi lookups", async () => {
    const { cg, urls } = client();
    expect(await cg.onchainTokensMulti("solana", [])).toEqual({ data: [] });
    expect(await cg.poolsMulti("solana", [])).toEqual({ data: [] });
    expect(urls).toHaveLength(0);
  });

  it("encodes path segments", async () => {
    const { cg, urls } = client();
    await cg.rwa("a/b");
    expect(urls[0]).toContain("/rwas/a%2Fb?");
  });

  it("labels paths without ids for call accounting", () => {
    expect(pathLabel("/rwas/markets")).toBe("/rwas/markets");
    expect(pathLabel("/rwas/tesla/market_chart")).toBe("/rwas/:id/market_chart");
    expect(pathLabel("/coins/markets")).toBe("/coins/markets");
    expect(pathLabel("/coins/tesla-xstock")).toBe("/coins/:id");
    expect(pathLabel(`/onchain/networks/solana/tokens/multi/${MINT},x`)).toBe(
      "/onchain/networks/solana/tokens/multi/:id",
    );
  });
});

describe("catalog", () => {
  it("has unique ids, a docs link and a purpose for every endpoint", () => {
    const ids = CATALOG.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const e of CATALOG) {
      expect(e.docs).toMatch(/^https:\/\/docs\.coingecko\.com\//);
      expect(e.powers.length).toBeGreaterThan(20);
      expect(e.callers.length).toBeGreaterThan(0);
    }
  });

  it("keeps the shared budget under the plan limit", () => {
    expect(
      BUDGET.recorderPerMinute + BUDGET.webPerMinute + BUDGET.headroomPerMinute,
    ).toBeLessThanOrEqual(BUDGET.planPerMinute);
  });
});
