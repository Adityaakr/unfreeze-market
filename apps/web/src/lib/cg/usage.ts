import "server-only";
import { BUDGET, CATALOG, assertNoKey, sanitizeSample, type CoinGecko } from "@unfreeze/coingecko";
import { CG_ASSETS } from "./assets";
import { cgCached, cgDiagnostics, cgSoft } from "./server";
import { hub } from "./stream";

/** The example every sample uses: Tesla's xStock, the most borrowed-against stock on Solana. */
const EX = CG_ASSETS.find((a) => a.ticker === "TSLA")!;
const MSTR = CG_ASSETS.find((a) => a.ticker === "MSTR")!;
const TSLAX_USDC_POOL = "8aDaBQkTrS6HVMjyc6EZebgdiaXhLYGriDWKWWp1NpFF";

type SampleFn = (cg: CoinGecko) => Promise<unknown>;

/** Live sample per catalog id, with the concrete request it makes. */
const SAMPLES: Record<string, { request: string; fn: SampleFn }> = {
  rwa: {
    request: `/rwas/${EX.rwaId}?tokens=true&tokenized_market_data=true&perps_market_data=true`,
    fn: (cg) => cg.rwa(EX.rwaId),
  },
  "rwas-markets": {
    request: "/rwas/markets?ids=nvidia,tesla&sparkline=true",
    fn: (cg) =>
      cg.rwasMarkets({
        ids: ["nvidia", "tesla"],
        sparkline: true,
        priceChangePercentage: ["24h", "7d"],
      }),
  },
  "rwa-tickers": {
    request: `/rwas/${EX.rwaId}/tickers?depth=true`,
    fn: (cg) => cg.rwaTickers(EX.rwaId),
  },
  "rwa-chart": {
    request: `/rwas/${EX.rwaId}/market_chart?days=7`,
    fn: (cg) => cg.rwaMarketChart(EX.rwaId, { days: 7 }),
  },
  derivatives: {
    request: `/derivatives?rwa_ids=${EX.rwaId}&contract_type=perpetual`,
    fn: (cg) => cg.derivatives({ rwaIds: [EX.rwaId] }),
  },
  "token-pools": {
    request: `/onchain/networks/solana/tokens/${EX.mint}/pools`,
    fn: (cg) => cg.tokenPools("solana", EX.mint),
  },
  "pools-multi": {
    request: `/onchain/networks/solana/pools/multi/${TSLAX_USDC_POOL}`,
    fn: (cg) => cg.poolsMulti("solana", [TSLAX_USDC_POOL]),
  },
  "pool-ohlcv": {
    request: `/onchain/networks/solana/pools/${TSLAX_USDC_POOL}/ohlcv/minute?aggregate=15&limit=4`,
    fn: (cg) => cg.poolOhlcv("solana", TSLAX_USDC_POOL, "minute", { aggregate: 15, limit: 4 }),
  },
  "token-trades": {
    request: `/onchain/networks/solana/tokens/${EX.mint}/trades`,
    fn: (cg) => cg.tokenTrades("solana", EX.mint),
  },
  "token-info": {
    request: `/onchain/networks/solana/tokens/${EX.mint}/info`,
    fn: (cg) => cg.onchainTokenInfo("solana", EX.mint),
  },
  "tokens-multi": {
    request: `/onchain/networks/solana/tokens/multi/${EX.mint},${MSTR.mint}`,
    fn: (cg) => cg.onchainTokensMulti("solana", [EX.mint, MSTR.mint]),
  },
  "top-holders": {
    request: `/onchain/networks/solana/tokens/${EX.mint}/top_holders`,
    fn: (cg) => cg.tokenTopHolders("solana", EX.mint),
  },
  "token-price": {
    request: `/onchain/simple/networks/solana/token_price/${EX.mint}`,
    fn: (cg) => cg.onchainTokenPrice("solana", [EX.mint]),
  },
  "public-treasury": {
    request: "/public_treasury/strategy",
    fn: (cg) => cg.publicTreasury("strategy"),
  },
  "simple-price": {
    request: "/simple/price?ids=bitcoin,solana,ethereum&vs_currencies=usd",
    fn: (cg) => cg.simplePrice(["bitcoin", "solana", "ethereum"]),
  },
  "coins-markets": {
    request: "/coins/markets?category=xstocks-ecosystem&per_page=3&sparkline=true",
    fn: (cg) => cg.coinsMarkets({ category: "xstocks-ecosystem", perPage: 3, sparkline: true }),
  },
  coin: { request: `/coins/${EX.coinId}`, fn: (cg) => cg.coin(EX.coinId!) },
  categories: {
    request: "/coins/categories (filtered to tokenized-stock)",
    fn: async (cg) =>
      (await cg.categories()).filter(
        (c) => c.id === "tokenized-stock" || c.id === "xstocks-ecosystem",
      ),
  },
  global: { request: "/global", fn: (cg) => cg.global() },
  trending: {
    request: "/search/trending",
    fn: async (cg) => ({ categories: (await cg.trending()).categories?.slice(0, 3) }),
  },
  news: {
    request: `/news?coin_id=${EX.coinId}&per_page=2`,
    fn: (cg) => cg.news({ coinId: EX.coinId!, perPage: 2 }),
  },
  key: { request: "/key", fn: (cg) => cg.key() },
};

export interface SampleResult {
  id: string;
  request: string;
  fetchedAt: string;
  sample: unknown;
}

export async function loadSample(id: string): Promise<SampleResult | null> {
  const s = SAMPLES[id];
  if (!s) return null;
  return cgSoft(`sample:${id}`, 300, async (cg) => {
    const raw = await s.fn(cg);
    const sample = sanitizeSample(raw, { maxItems: 2, maxString: 140, maxDepth: 5, maxKeys: 18 });
    assertNoKey(JSON.stringify(sample), process.env.COINGECKO_API_KEY);
    return { id, request: s.request, fetchedAt: new Date().toISOString(), sample };
  });
}

export const SAMPLE_IDS = Object.keys(SAMPLES);

export async function loadUsage() {
  const key = await cgCached("key", 120, (cg) => cg.key()).catch(() => null);
  return {
    catalog: CATALOG.map((e) => ({ ...e, sample: e.id in SAMPLES })),
    budget: BUDGET,
    key: key
      ? {
          plan: key.plan,
          ratePerMinute: key.rate_limit_request_per_minute,
          monthlyCredits: key.monthly_call_credit,
          usedThisMonth: key.current_total_monthly_calls,
          remainingThisMonth: key.current_remaining_monthly_calls,
        }
      : null,
    server: cgDiagnostics(),
    stream: hub().diagnostics(),
  };
}
