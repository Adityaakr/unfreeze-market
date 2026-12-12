/** Response types for the endpoints Unfreeze uses. Fields observed on the Analyst plan, Dec 2026. */

export interface RwaListItem {
  id: string;
  symbol: string;
  name: string;
  asset_type: string;
}

export interface RwaToken {
  id: string;
  symbol: string;
  name: string;
  /** Platform id (e.g. "solana") to contract address / mint. */
  platforms: Record<string, string>;
  issuer_details?: { id: string; name: string } | null;
  perps_market_data?: { volume_24h: number | null; open_interest_24h: number | null } | null;
}

export interface RwaDetail {
  id: string;
  symbol: string;
  name: string;
  asset_type: string;
  web_slug?: string;
  tokens?: RwaToken[];
  tokenized_market_data?: {
    current_price: number | null;
    market_cap: number | null;
    total_volume: number | null;
    high_24h?: number | null;
    low_24h?: number | null;
    last_updated?: string | null;
    [k: string]: unknown;
  } | null;
  perps_market_data?: { volume_24h: number | null; open_interest_24h: number | null } | null;
  last_updated?: string;
}

export interface RwaTicker {
  base: string;
  target: string;
  market: { name: string; identifier: string; has_trading_incentive?: boolean };
  last: number | null;
  volume: number | null;
  /** 2% depth in USD, present with depth=true. */
  cost_to_move_up_usd?: number | null;
  cost_to_move_down_usd?: number | null;
  converted_last: { usd?: number | null; btc?: number | null; eth?: number | null };
  converted_volume: { usd?: number | null; btc?: number | null; eth?: number | null };
  bid_ask_spread_percentage: number | null;
  timestamp: string | null;
  last_traded_at: string | null;
  last_fetch_at: string | null;
  is_anomaly: boolean;
  is_stale: boolean;
  trade_url?: string | null;
  coin_id: string;
  target_coin_id?: string | null;
  coin_mcap_usd?: number | null;
}

export interface RwaTickersResponse {
  name: string;
  tickers: RwaTicker[];
}

export interface DerivativeTicker {
  market: string;
  symbol: string;
  index_id: string | null;
  coin_id: string | null;
  rwa_id?: string | null;
  exchange_id?: string | null;
  /** Price as a decimal string. */
  price: string | null;
  price_percentage_change_24h: number | null;
  contract_type: string;
  index: number | null;
  basis: number | null;
  spread: number | null;
  funding_rate: number | null;
  open_interest: number | null;
  volume_24h: number | null;
  /** Unix seconds. */
  last_traded_at: number | null;
  expired_at: number | null;
}

export interface OnchainPoolAttributes {
  address: string;
  name: string;
  base_token_price_usd: string | null;
  quote_token_price_usd: string | null;
  base_token_price_quote_token?: string | null;
  token_price_usd?: string | null;
  pool_created_at?: string | null;
  fdv_usd?: string | null;
  market_cap_usd?: string | null;
  reserve_in_usd: string | null;
  price_change_percentage?: Record<string, string | null>;
  transactions?: Record<string, { buys: number; sells: number; buyers?: number; sellers?: number }>;
  volume_usd?: Record<string, string | null>;
  [k: string]: unknown;
}

export interface OnchainPool {
  id: string;
  type: "pool";
  attributes: OnchainPoolAttributes;
  relationships?: {
    base_token?: { data: { id: string; type: string } };
    quote_token?: { data: { id: string; type: string } };
    dex?: { data: { id: string; type: string } };
  };
}

export interface OnchainPoolsResponse {
  data: OnchainPool[];
}

export interface OnchainOhlcvResponse {
  data: {
    id: string;
    type: string;
    attributes: {
      /** [unix seconds, open, high, low, close, volume] */
      ohlcv_list: [number, number, number, number, number, number][];
    };
  };
  meta?: {
    base?: { address: string; name?: string; symbol?: string };
    quote?: { address: string; name?: string; symbol?: string };
  };
}

export interface OnchainTrade {
  id: string;
  type: "trade";
  attributes: {
    block_number: number;
    tx_hash: string;
    tx_from_address: string;
    from_token_amount: string;
    to_token_amount: string;
    price_from_in_usd: string;
    price_to_in_usd: string;
    block_timestamp: string;
    kind: "buy" | "sell";
    volume_in_usd: string;
    from_token_address: string;
    to_token_address: string;
    [k: string]: unknown;
  };
}

export interface OnchainTradesResponse {
  data: OnchainTrade[];
}

export interface OnchainTokenPriceResponse {
  data: {
    id: string;
    type: string;
    attributes: {
      token_prices: Record<string, string | null>;
      market_cap_usd?: Record<string, string | null>;
      h24_volume_usd?: Record<string, string | null>;
      h24_price_change_percentage?: Record<string, string | null>;
      total_reserve_in_usd?: Record<string, string | null>;
      last_trade_timestamp?: Record<string, number | null>;
    };
  };
}

export interface TreasuryHolding {
  coin_id: string;
  amount: number;
  percentage_of_total_supply?: number | null;
  amount_per_share: number | null;
  entity_value_usd_percentage?: number | null;
  current_value_usd: number | null;
  [k: string]: unknown;
}

export interface PublicTreasuryEntity {
  name: string;
  id: string;
  type: string;
  symbol: string;
  country?: string;
  total_treasury_value_usd: number | null;
  m_nav: number | null;
  total_asset_value_per_share_usd: number | null;
  holdings: TreasuryHolding[];
  [k: string]: unknown;
}

export interface EntityListItem {
  id: string;
  symbol: string;
  name: string;
  country?: string;
}

/** /simple/price: coin id -> currency -> value; with include_last_updated_at adds last_updated_at. */
export type SimplePriceResponse = Record<string, Record<string, number>>;

export interface MarketChartResponse {
  prices: [number, number][];
  market_caps?: [number, number][];
  total_volumes?: [number, number][];
}

export interface KeyUsage {
  plan: string;
  rate_limit_request_per_minute: number;
  monthly_call_credit: number;
  current_total_monthly_calls: number;
  current_remaining_monthly_calls: number;
}
