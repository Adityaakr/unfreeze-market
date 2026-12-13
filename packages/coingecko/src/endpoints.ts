import { CoinGeckoHttp, type CoinGeckoClientOptions } from "./client";
import type {
  CoinCategory,
  CoinDetail,
  CoinMarket,
  DerivativeTicker,
  GlobalResponse,
  NewsItem,
  OnchainTokenInfo,
  OnchainTokenResponse,
  OnchainTokensMultiResponse,
  OnchainTopHolders,
  RwaMarket,
  RwaMarketChartResponse,
  TrendingResponse,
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

  static fromEnv(
    env: Record<string, string | undefined> = process.env,
    opts: Partial<CoinGeckoClientOptions> = {},
  ): CoinGecko {
    const apiKey = env.COINGECKO_API_KEY;
    if (!apiKey) throw new Error("COINGECKO_API_KEY is not set");
    return new CoinGecko({ apiKey, ...opts });
  }

  // ---- RWA (tokenized stocks) ----
  rwasList(): Promise<RwaListItem[]> {
    return this.http.get("/rwas/list");
  }

  rwa(
    id: string,
    opts: { tokens?: boolean; tokenizedMarketData?: boolean; perpsMarketData?: boolean } = {},
  ): Promise<RwaDetail> {
    return this.http.get(`/rwas/${enc(id)}`, {
      tokens: opts.tokens ?? true,
      tokenized_market_data: opts.tokenizedMarketData ?? true,
      perps_market_data: opts.perpsMarketData ?? true,
    });
  }

  /** Market data for many RWAs at once (up to 250 ids), optionally with a 7-day sparkline. */
  rwasMarkets(
    opts: {
      ids?: string[];
      assetType?: "stock" | "etf" | "commodity";
      sparkline?: boolean;
      priceChangePercentage?: string[];
      perPage?: number;
    } = {},
  ): Promise<RwaMarket[]> {
    return this.http.get("/rwas/markets", {
      ids: opts.ids,
      asset_type: opts.assetType,
      sparkline: opts.sparkline,
      price_change_percentage: opts.priceChangePercentage,
      per_page: opts.perPage,
    });
  }

  rwaTickers(
    id: string,
    opts: { depth?: boolean; page?: number } = {},
  ): Promise<RwaTickersResponse> {
    return this.http.get(`/rwas/${enc(id)}/tickers`, {
      depth: opts.depth ?? true,
      page: opts.page,
    });
  }

  /** Aggregate tokenized price, market cap and volume across every wrapper of the stock. */
  rwaMarketChart(
    id: string,
    opts: { vsCurrency?: string; days: number | "max"; interval?: string },
  ): Promise<RwaMarketChartResponse> {
    return this.http.get(`/rwas/${enc(id)}/market_chart`, {
      vs_currency: opts.vsCurrency ?? "usd",
      days: opts.days,
      interval: opts.interval,
    });
  }

  // ---- Derivatives (equity perps) ----
  derivatives(opts: {
    rwaIds: string[];
    contractType?: "perpetual" | "futures";
  }): Promise<DerivativeTicker[]> {
    return this.http.get("/derivatives", {
      rwa_ids: opts.rwaIds,
      contract_type: opts.contractType ?? "perpetual",
    });
  }

  // ---- Onchain (GeckoTerminal) ----
  tokenPools(
    network: string,
    mint: string,
    opts: { page?: number; sort?: string } = {},
  ): Promise<OnchainPoolsResponse> {
    return this.http.get(`/onchain/networks/${enc(network)}/tokens/${enc(mint)}/pools`, {
      page: opts.page,
      sort: opts.sort,
    });
  }

  /** Up to 30 pools per call. */
  poolsMulti(network: string, pools: string[]): Promise<OnchainPoolsResponse> {
    if (pools.length === 0) return Promise.resolve({ data: [] });
    return this.http.get(
      `/onchain/networks/${enc(network)}/pools/multi/${pools.map(enc).join(",")}`,
    );
  }

  poolOhlcv(
    network: string,
    pool: string,
    timeframe: OhlcvTimeframe,
    opts: {
      aggregate?: number;
      beforeTimestamp?: number;
      limit?: number;
      currency?: "usd" | "token";
      token?: "base" | "quote" | string;
    } = {},
  ): Promise<OnchainOhlcvResponse> {
    return this.http.get(
      `/onchain/networks/${enc(network)}/pools/${enc(pool)}/ohlcv/${timeframe}`,
      {
        aggregate: opts.aggregate,
        before_timestamp: opts.beforeTimestamp,
        limit: opts.limit,
        currency: opts.currency,
        token: opts.token,
      },
    );
  }

  poolTrades(
    network: string,
    pool: string,
    opts: { minVolumeUsd?: number } = {},
  ): Promise<OnchainTradesResponse> {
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

  /** Recent trades across a token's pools (last 24h, up to 300). */
  tokenTrades(
    network: string,
    address: string,
    opts: { minVolumeUsd?: number } = {},
  ): Promise<OnchainTradesResponse> {
    return this.http.get(`/onchain/networks/${enc(network)}/tokens/${enc(address)}/trades`, {
      trade_volume_in_usd_greater_than: opts.minVolumeUsd,
    });
  }

  /** Token market data; with includeTopPools the top pools come back in `included`. */
  onchainToken(
    network: string,
    address: string,
    opts: { includeTopPools?: boolean } = {},
  ): Promise<OnchainTokenResponse> {
    return this.http.get(`/onchain/networks/${enc(network)}/tokens/${enc(address)}`, {
      include: opts.includeTopPools ? "top_pools" : undefined,
    });
  }

  /** Name, logo, GT score, holders count and distribution, mint and freeze authority. */
  onchainTokenInfo(network: string, address: string): Promise<OnchainTokenInfo> {
    return this.http.get(`/onchain/networks/${enc(network)}/tokens/${enc(address)}/info`);
  }

  /** Up to 30 token addresses per call: names, logos and prices in one request. */
  onchainTokensMulti(network: string, addresses: string[]): Promise<OnchainTokensMultiResponse> {
    if (addresses.length === 0) return Promise.resolve({ data: [] });
    return this.http.get(
      `/onchain/networks/${enc(network)}/tokens/multi/${addresses.map(enc).join(",")}`,
    );
  }

  /** Largest holders of a token (Analyst plan). */
  tokenTopHolders(
    network: string,
    address: string,
    opts: { holders?: number } = {},
  ): Promise<OnchainTopHolders> {
    return this.http.get(`/onchain/networks/${enc(network)}/tokens/${enc(address)}/top_holders`, {
      holders: opts.holders,
    });
  }

  /** Up to 100 token addresses per call. */
  onchainTokenPrice(network: string, addresses: string[]): Promise<OnchainTokenPriceResponse> {
    return this.http.get(
      `/onchain/simple/networks/${enc(network)}/token_price/${addresses.map(enc).join(",")}`,
      {
        include_market_cap: true,
        include_24hr_vol: true,
        include_24hr_price_change: true,
        include_total_reserve_in_usd: true,
        include_last_trade_timestamp: true,
      },
    );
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
  coinMarketChartRange(
    id: string,
    opts: { from: number; to: number; vsCurrency?: string },
  ): Promise<MarketChartResponse> {
    return this.http.get(`/coins/${enc(id)}/market_chart/range`, {
      vs_currency: opts.vsCurrency ?? "usd",
      from: opts.from,
      to: opts.to,
    });
  }

  /** Price, market cap and volume history; days >= 2 gives hourly points, <= 1 gives 5-minute points. */
  coinMarketChart(
    id: string,
    opts: { days: number | "max"; vsCurrency?: string; interval?: "daily" },
  ): Promise<MarketChartResponse> {
    return this.http.get(`/coins/${enc(id)}/market_chart`, {
      vs_currency: opts.vsCurrency ?? "usd",
      days: opts.days,
      interval: opts.interval,
    });
  }

  /** Coin metadata, logo and market data (no tickers, no social data). */
  coin(id: string): Promise<CoinDetail> {
    return this.http.get(`/coins/${enc(id)}`, {
      localization: false,
      tickers: false,
      market_data: true,
      community_data: false,
      developer_data: false,
      sparkline: false,
    });
  }

  /** Market rows by ids or by category (e.g. `tokenized-stock`, `xstocks-ecosystem`). */
  coinsMarkets(opts: {
    ids?: string[];
    category?: string;
    vsCurrency?: string;
    perPage?: number;
    page?: number;
    order?: string;
    sparkline?: boolean;
    priceChangePercentage?: string[];
  }): Promise<CoinMarket[]> {
    return this.http.get("/coins/markets", {
      vs_currency: opts.vsCurrency ?? "usd",
      ids: opts.ids,
      category: opts.category,
      order: opts.order ?? "market_cap_desc",
      per_page: opts.perPage ?? 100,
      page: opts.page,
      sparkline: opts.sparkline,
      price_change_percentage: opts.priceChangePercentage,
    });
  }

  /** Every category with market cap, 24h change and volume. */
  categories(opts: { order?: string } = {}): Promise<CoinCategory[]> {
    return this.http.get("/coins/categories", { order: opts.order });
  }

  /** Total market cap, volume and dominance. */
  global(): Promise<GlobalResponse> {
    return this.http.get("/global");
  }

  /** Trending coins and categories in the last 24h. */
  trending(): Promise<TrendingResponse> {
    return this.http.get("/search/trending");
  }

  /** News and guides, optionally for one coin (Analyst plan). */
  news(opts: { coinId?: string; perPage?: number; page?: number } = {}): Promise<NewsItem[]> {
    return this.http.get("/news", {
      coin_id: opts.coinId,
      per_page: opts.perPage,
      page: opts.page,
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
