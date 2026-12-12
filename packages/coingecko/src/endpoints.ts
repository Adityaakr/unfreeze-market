import { CoinGeckoHttp, type CoinGeckoClientOptions } from "./client";
import type {
  DerivativeTicker,
  KeyUsage,
  EntityListItem,
  MarketChartResponse,
  OnchainOhlcvResponse,
  OnchainPoolsResponse,
  OnchainTokenPriceResponse,
  OnchainTradesResponse,
  PublicTreasuryEntity,
  RwaDetail,
  RwaListItem,
  RwaTickersResponse,
  SimplePriceResponse,
} from "./types";

const enc = encodeURIComponent;

export type OhlcvTimeframe = "second" | "minute" | "hour" | "day";

/**
 * Typed CoinGecko Pro client for the endpoints in the Unfreeze spec.
 * Construct once per process; it shares one rate limiter across all calls.
 */
export class CoinGecko {
  readonly http: CoinGeckoHttp;
  constructor(opts: CoinGeckoClientOptions) {
    this.http = new CoinGeckoHttp(opts);
  }

  static fromEnv(env: Record<string, string | undefined> = process.env, opts: Partial<CoinGeckoClientOptions> = {}): CoinGecko {
    const apiKey = env.COINGECKO_API_KEY;
    if (!apiKey) throw new Error("COINGECKO_API_KEY is not set");
    return new CoinGecko({ apiKey, ...opts });
  }

  // ---- RWA (tokenized stocks) ----
  rwasList(): Promise<RwaListItem[]> {
    return this.http.get("/rwas/list");
  }

  rwa(id: string, opts: { tokens?: boolean; tokenizedMarketData?: boolean; perpsMarketData?: boolean } = {}): Promise<RwaDetail> {
    return this.http.get(`/rwas/${enc(id)}`, {
      tokens: opts.tokens ?? true,
      tokenized_market_data: opts.tokenizedMarketData ?? true,
      perps_market_data: opts.perpsMarketData ?? true,
    });
  }

  rwaTickers(id: string, opts: { depth?: boolean; page?: number } = {}): Promise<RwaTickersResponse> {
    return this.http.get(`/rwas/${enc(id)}/tickers`, { depth: opts.depth ?? true, page: opts.page });
  }

  rwaMarketChart(id: string, opts: { vsCurrency?: string; days: number | "max"; interval?: string }): Promise<MarketChartResponse> {
    return this.http.get(`/rwas/${enc(id)}/market_chart`, {
      vs_currency: opts.vsCurrency ?? "usd",
      days: opts.days,
      interval: opts.interval,
    });
  }

  // ---- Derivatives (equity perps) ----
  derivatives(opts: { rwaIds: string[]; contractType?: "perpetual" | "futures" }): Promise<DerivativeTicker[]> {
    return this.http.get("/derivatives", {
      rwa_ids: opts.rwaIds,
      contract_type: opts.contractType ?? "perpetual",
    });
  }

  // ---- Onchain (GeckoTerminal) ----
  tokenPools(network: string, mint: string, opts: { page?: number; sort?: string } = {}): Promise<OnchainPoolsResponse> {
    return this.http.get(`/onchain/networks/${enc(network)}/tokens/${enc(mint)}/pools`, {
      page: opts.page,
      sort: opts.sort,
    });
  }

  /** Up to 30 pools per call. */
  poolsMulti(network: string, pools: string[]): Promise<OnchainPoolsResponse> {
    if (pools.length === 0) return Promise.resolve({ data: [] });
    return this.http.get(`/onchain/networks/${enc(network)}/pools/multi/${pools.map(enc).join(",")}`);
  }

  poolOhlcv(
    network: string,
    pool: string,
    timeframe: OhlcvTimeframe,
    opts: { aggregate?: number; beforeTimestamp?: number; limit?: number; currency?: "usd" | "token"; token?: "base" | "quote" | string } = {},
  ): Promise<OnchainOhlcvResponse> {
    return this.http.get(`/onchain/networks/${enc(network)}/pools/${enc(pool)}/ohlcv/${timeframe}`, {
      aggregate: opts.aggregate,
      before_timestamp: opts.beforeTimestamp,
      limit: opts.limit,
      currency: opts.currency,
      token: opts.token,
    });
  }

  poolTrades(network: string, pool: string, opts: { minVolumeUsd?: number } = {}): Promise<OnchainTradesResponse> {
    return this.http.get(`/onchain/networks/${enc(network)}/pools/${enc(pool)}/trades`, {
      trade_volume_in_usd_greater_than: opts.minVolumeUsd,
    });
  }

  /** Swaps in a window (max 30 days). Times are ISO strings or unix seconds. */
  poolTradesRange(
    network: string,
    pool: string,
    opts: { from: string | number; to: string | number; page?: number },
  ): Promise<OnchainTradesResponse> {
    return this.http.get(`/onchain/networks/${enc(network)}/pools/${enc(pool)}/trades/range`, {
      from: opts.from,
      to: opts.to,
      page: opts.page,
    });
  }

  /** Up to 100 token addresses per call. */
  onchainTokenPrice(network: string, addresses: string[]): Promise<OnchainTokenPriceResponse> {
    return this.http.get(`/onchain/simple/networks/${enc(network)}/token_price/${addresses.map(enc).join(",")}`, {
      include_market_cap: true,
      include_24hr_vol: true,
      include_24hr_price_change: true,
      include_total_reserve_in_usd: true,
      include_last_trade_timestamp: true,
    });
  }

  // ---- Treasury companies ----
  publicTreasury(entityId: string): Promise<PublicTreasuryEntity> {
    return this.http.get(`/public_treasury/${enc(entityId)}`);
  }

  entitiesList(opts: { page?: number; perPage?: number } = {}): Promise<EntityListItem[]> {
    return this.http.get("/entities/list", { page: opts.page, per_page: opts.perPage });
  }

  // ---- Coins ----
  /** Price history between two unix-second timestamps. */
  coinMarketChartRange(id: string, opts: { from: number; to: number; vsCurrency?: string }): Promise<MarketChartResponse> {
    return this.http.get(`/coins/${enc(id)}/market_chart/range`, {
      vs_currency: opts.vsCurrency ?? "usd",
      from: opts.from,
      to: opts.to,
    });
  }

  /** Plan, rate limit and monthly credit usage of the key. */
  key(): Promise<KeyUsage> {
    return this.http.get("/key");
  }

  simplePrice(ids: string[], vsCurrencies: string[] = ["usd"]): Promise<SimplePriceResponse> {
    return this.http.get("/simple/price", {
      ids,
      vs_currencies: vsCurrencies,
      include_last_updated_at: true,
      precision: "full",
    });
  }
}
