/** CoinGecko-derived view models. Every section may be null: the UI shows a dash, never a guess. */

export type {
  CgCandle,
  CgChart,
  CgFreezeBand,
  CgHolder,
  CgIssuerToken,
  CgNews,
  CgPerp,
  CgPerpSummary,
  CgPool,
  CgRwaSummary,
  CgTokenFacts,
  CgTrade,
  CgTreasury,
} from "@unfreeze/coingecko/views";
import type {
  CgChart,
  CgHolder,
  CgNews,
  CgPerpSummary,
  CgPool,
  CgRwaSummary,
  CgTokenFacts,
  CgTrade,
  CgTreasury,
} from "@unfreeze/coingecko/views";

export interface CgAssetBundle {
  symbol: string;
  ticker: string;
  rwaId: string;
  mint: string;
  fetchedAt: string;
  enabled: boolean;
  rwa: CgRwaSummary | null;
  perps: CgPerpSummary | null;
  pools: CgPool[] | null;
  chart: CgChart | null;
  trades: CgTrade[] | null;
  facts: CgTokenFacts | null;
  holders: CgHolder[] | null;
  treasury: CgTreasury | null;
  news: CgNews[] | null;
}

export interface CgMarketRow {
  rwaId: string;
  ticker: string;
  symbol: string;
  name: string;
  kind: "stock" | "etf" | "treasury";
  image: string | null;
  price: number | null;
  marketCap: number | null;
  volume24h: number | null;
  change1h: number | null;
  change24h: number | null;
  change7d: number | null;
  sparkline: number[];
}

export interface CgCategory {
  id: string;
  name: string;
  marketCap: number | null;
  change24h: number | null;
  volume24h: number | null;
}

export interface CgMarketContext {
  fetchedAt: string;
  enabled: boolean;
  coins: {
    id: string;
    symbol: string;
    price: number | null;
    change24h: number | null;
    image: string | null;
  }[];
  global: { marketCap: number | null; change24h: number | null; volume24h: number | null } | null;
  categories: CgCategory[];
  trendingCategories: { name: string; change24h: number | null }[];
  rows: CgMarketRow[];
  logos: Record<string, string>;
}
