/**
 * View models built from CoinGecko responses, and the pure functions that build them. Every field
 * that CoinGecko did not return is null, so screens render a dash and never a guess.
 */
import type {
  DerivativeTicker,
  NewsItem,
  OnchainOhlcvResponse,
  OnchainPool,
  OnchainTokenInfo,
  OnchainTopHolders,
  OnchainTrade,
  PublicTreasuryEntity,
  RwaDetail,
} from "./types";

export interface CgIssuerToken {
  coinId: string;
  symbol: string;
  name: string;
  issuer: string | null;
  chains: string[];
  solanaMint: string | null;
  perpsVolume24h: number | null;
  perpsOpenInterest: number | null;
  /** True for the mint the lending markets accept. */
  collateral: boolean;
}

export interface CgRwaSummary {
  name: string;
  image: string | null;
  price: number | null;
  marketCap: number | null;
  volume24h: number | null;
  high24h: number | null;
  low24h: number | null;
  change24h: number | null;
  change7d: number | null;
  change30d: number | null;
  perpsVolume24h: number | null;
  perpsOpenInterest: number | null;
  lastUpdated: string | null;
  tokens: CgIssuerToken[];
}

export interface CgPerp {
  venue: string;
  symbol: string;
  price: number | null;
  index: number | null;
  /** Percent, as CoinGecko reports it. */
  basis: number | null;
  /** Percent per funding interval, as CoinGecko reports it. */
  fundingRate: number | null;
  openInterest: number | null;
  volume24h: number | null;
  lastTradedAt: number | null;
}

export interface CgPerpSummary {
  venues: number;
  openInterest: number;
  volume24h: number;
  /** OI-weighted mean of the venue values (percent). */
  basis: number | null;
  fundingRate: number | null;
  /** OI-weighted perp price. */
  price: number | null;
  rows: CgPerp[];
}

export interface CgPool {
  address: string;
  name: string;
  dex: string;
  /** Mint of the pool's base token (prices and stream trades are for this side). */
  baseMint: string | null;
  quoteMint: string | null;
  priceUsd: number | null;
  reserveUsd: number | null;
  volume24h: number | null;
  change24h: number | null;
  buys24h: number | null;
  sells24h: number | null;
  createdAt: string | null;
}

export interface CgCandle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export interface CgFreezeBand {
  start: number;
  t1: number;
  t2: number;
}

export interface CgChart {
  pool: { address: string; name: string; dex: string } | null;
  candles: CgCandle[];
  /** Aggregate tokenized price (hourly) from /rwas/{id}/market_chart: [unix s, usd]. */
  aggregate: [number, number][];
  freezes: CgFreezeBand[];
}

export interface CgTrade {
  id: string;
  at: string;
  kind: "buy" | "sell";
  priceUsd: number | null;
  volumeUsd: number | null;
  amount: number | null;
  dex: string | null;
  pool: string | null;
  tx: string;
}

export interface CgTokenFacts {
  symbol: string;
  name: string;
  image: string | null;
  decimals: number | null;
  gtScore: number | null;
  gtVerified: boolean | null;
  holders: number | null;
  top10Share: number | null;
  distribution: { label: string; pct: number }[];
  mintAuthority: string | null;
  freezeAuthority: string | null;
  websites: string[];
  description: string | null;
  categories: string[];
}

export interface CgHolder {
  rank: number;
  address: string;
  label: string | null;
  pct: number | null;
  valueUsd: number | null;
}

export interface CgTreasury {
  entity: string;
  name: string;
  symbol: string;
  coin: string;
  coinPrice: number | null;
  amount: number | null;
  perShare: number | null;
  mNav: number | null;
  navPerShare: number | null;
  treasuryValue: number | null;
  unrealizedPnl: number | null;
  avgEntry: number | null;
}

export interface CgNews {
  title: string;
  url: string;
  source: string | null;
  postedAt: string;
  type: string;
  image: string | null;
}

// ---------------------------------------------------------------------------------------------
// Mappers

/** Finite number or null (CoinGecko sends numbers, numeric strings and nulls). */
export function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

export function mapRwa(d: RwaDetail, collateralMint: string): CgRwaSummary {
  const m = d.tokenized_market_data ?? null;
  const tokens: CgIssuerToken[] = (d.tokens ?? []).map((t) => {
    const sol = t.platforms?.solana ?? null;
    return {
      coinId: t.id,
      symbol: t.symbol.toUpperCase().replace(/X$/, "x").replace(/ON$/, "on"),
      name: t.name,
      issuer: t.issuer_details?.name ?? null,
      chains: Object.keys(t.platforms ?? {}),
      solanaMint: sol,
      perpsVolume24h: num(t.perps_market_data?.volume_24h),
      perpsOpenInterest: num(t.perps_market_data?.open_interest_24h),
      collateral: sol !== null && sol === collateralMint,
    };
  });
  tokens.sort(
    (a, b) =>
      Number(b.collateral) - Number(a.collateral) ||
      Number(!!b.solanaMint) - Number(!!a.solanaMint),
  );
  return {
    name: d.name,
    image: d.image?.large ?? d.image?.small ?? null,
    price: num(m?.current_price),
    marketCap: num(m?.market_cap),
    volume24h: num(m?.total_volume),
    high24h: num(m?.high_24h),
    low24h: num(m?.low_24h),
    change24h: num(m?.price_change_percentage_24h),
    change7d: num(m?.price_change_percentage_7d_in_currency),
    change30d: num(m?.price_change_percentage_30d_in_currency),
    perpsVolume24h: num(d.perps_market_data?.volume_24h),
    perpsOpenInterest: num(d.perps_market_data?.open_interest_24h),
    lastUpdated: m?.last_updated ?? d.last_updated ?? null,
    tokens,
  };
}

/** Open-interest weighted summary of equity perps, venues sorted by open interest. */
export function summarizePerps(rows: DerivativeTicker[], limit = 12): CgPerpSummary {
  const perps: CgPerp[] = rows
    .filter((r) => r.contract_type === "perpetual" && !r.expired_at)
    .map((r) => ({
      venue: r.market,
      symbol: r.symbol,
      price: num(r.price),
      index: num(r.index),
      basis: num(r.basis),
      fundingRate: num(r.funding_rate),
      openInterest: num(r.open_interest),
      volume24h: num(r.volume_24h),
      lastTradedAt: num(r.last_traded_at),
    }))
    .sort((a, b) => (b.openInterest ?? 0) - (a.openInterest ?? 0));
  const wavg = (pick: (p: CgPerp) => number | null): number | null => {
    let w = 0;
    let s = 0;
    for (const p of perps) {
      const v = pick(p);
      const oi = p.openInterest ?? 0;
      if (v === null || oi <= 0) continue;
      w += oi;
      s += v * oi;
    }
    return w > 0 ? s / w : null;
  };
  return {
    venues: perps.length,
    openInterest: perps.reduce((a, p) => a + (p.openInterest ?? 0), 0),
    volume24h: perps.reduce((a, p) => a + (p.volume24h ?? 0), 0),
    basis: wavg((p) => p.basis),
    fundingRate: wavg((p) => p.fundingRate),
    price: wavg((p) => p.price),
    rows: perps.slice(0, limit),
  };
}

export function mapPools(pools: OnchainPool[], limit = 10): CgPool[] {
  return pools
    .map((p) => {
      const a = p.attributes;
      const tx = a.transactions?.h24;
      const mintOf = (id: string | undefined) => (id ? id.slice(id.indexOf("_") + 1) : null);
      return {
        address: a.address,
        name: a.name,
        dex: p.relationships?.dex?.data.id ?? "",
        baseMint: mintOf(p.relationships?.base_token?.data.id),
        quoteMint: mintOf(p.relationships?.quote_token?.data.id),
        priceUsd: num(a.base_token_price_usd),
        reserveUsd: num(a.reserve_in_usd),
        volume24h: num(a.volume_usd?.h24),
        change24h: num(a.price_change_percentage?.h24),
        buys24h: tx ? tx.buys : null,
        sells24h: tx ? tx.sells : null,
        createdAt: a.pool_created_at ?? null,
      };
    })
    .sort((a, b) => (b.reserveUsd ?? 0) - (a.reserveUsd ?? 0))
    .slice(0, limit);
}

/** Candles oldest first, without non-finite rows. */
export function mapCandles(r: OnchainOhlcvResponse): CgCandle[] {
  return (r.data?.attributes?.ohlcv_list ?? [])
    .filter((c) => c.every((x) => Number.isFinite(x)))
    .map(([t, o, h, l, c, v]) => ({ t, o, h, l, c, v }))
    .sort((a, b) => a.t - b.t);
}

/** Trades newest first. `mint` decides the side's token amount and price. */
export function mapTrades(rows: OnchainTrade[], mint: string, limit = 50): CgTrade[] {
  return rows
    .filter((t) => !t.attributes.is_anomalous)
    .map((t) => {
      const a = t.attributes;
      const sold = a.from_token_address === mint;
      return {
        id: t.id,
        at: a.block_timestamp,
        kind: a.kind,
        priceUsd: num(sold ? a.price_from_in_usd : a.price_to_in_usd),
        volumeUsd: num(a.volume_in_usd),
        amount: num(sold ? a.from_token_amount : a.to_token_amount),
        dex: a.pool_dex ?? null,
        pool: a.pool_address ?? null,
        tx: a.tx_hash,
      };
    })
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit);
}

const DIST_LABEL: Record<string, string> = {
  top_10: "Top 10",
  "11_20": "11–20",
  "21_40": "21–40",
  rest: "Rest",
};

export function mapTokenInfo(r: OnchainTokenInfo): CgTokenFacts {
  const a = r.data.attributes;
  const dist = a.holders?.distribution_percentage ?? {};
  const distribution = Object.entries(dist)
    .map(([k, v]) => ({ label: DIST_LABEL[k] ?? k, pct: num(v) }))
    .filter((d): d is { label: string; pct: number } => d.pct !== null);
  return {
    symbol: a.symbol,
    name: a.name,
    image: a.image?.large ?? a.image_url ?? null,
    decimals: a.decimals ?? null,
    gtScore: num(a.gt_score),
    gtVerified: typeof a.gt_verified === "boolean" ? a.gt_verified : null,
    holders: num(a.holders?.count),
    top10Share: num(dist.top_10),
    distribution,
    mintAuthority: a.mint_authority ?? null,
    freezeAuthority: a.freeze_authority ?? null,
    websites: a.websites ?? [],
    description: a.description ? a.description.replace(/^"|"$/g, "").trim() : null,
    categories: a.categories ?? [],
  };
}

export function mapHolders(
  r: OnchainTopHolders,
  labels: Record<string, string> = {},
  limit = 10,
): CgHolder[] {
  return (r.data?.attributes?.holders ?? []).slice(0, limit).map((h) => ({
    rank: h.rank,
    address: h.address,
    label: labels[h.address] ?? h.label ?? null,
    pct: num(h.percentage),
    valueUsd: num(h.value),
  }));
}

export function mapTreasury(
  e: PublicTreasuryEntity,
  coin: string,
  coinPrice: number | null,
): CgTreasury {
  const h = e.holdings.find((x) => x.coin_id === coin) ?? e.holdings[0];
  return {
    entity: e.id,
    name: e.name,
    symbol: e.symbol,
    coin: h?.coin_id ?? coin,
    coinPrice,
    amount: num(h?.amount),
    perShare: num(h?.amount_per_share),
    mNav: num(e.m_nav),
    navPerShare: num(e.total_asset_value_per_share_usd),
    treasuryValue: num(e.total_treasury_value_usd),
    unrealizedPnl: num(e.unrealized_pnl ?? h?.unrealized_pnl),
    avgEntry: num(h?.average_entry_value_usd),
  };
}

export function mapNews(items: NewsItem[], limit = 6): CgNews[] {
  return items.slice(0, limit).map((n) => ({
    title: n.title,
    url: n.url,
    source: n.source_name ?? n.author ?? null,
    postedAt: n.posted_at,
    type: n.type,
    image: n.image ?? null,
  }));
}
