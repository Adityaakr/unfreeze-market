import type { CoinGecko, DerivativeTicker, OnchainPool, RwaTicker } from "@unfreeze/coingecko";
import type { AssetConfig } from "../config";
import type { AssetState, PoolRef, QuoteRow, SolanaToken } from "../types";

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};
const date = (v: unknown): Date | null => {
  if (v === null || v === undefined || v === "") return null;
  const d = typeof v === "number" ? new Date(v < 1e12 ? v * 1000 : v) : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
};

/** Discover Solana wrapper mints (from /rwas/{id}) and their pools (from /tokens/{mint}/pools). */
export async function discoverAsset(cg: CoinGecko, cfg: AssetConfig): Promise<{ state: AssetState; aggregate: QuoteRow | null }> {
  const detail = await cg.rwa(cfg.rwaId);
  const solanaTokens: SolanaToken[] = [];
  const coinIdToMint: Record<string, string> = {};
  const xstockMint = (detail.tokens ?? []).find((t) => t.issuer_details?.id === "xstocks-ecosystem")?.platforms.solana;
  for (const t of detail.tokens ?? []) {
    const mint = t.platforms.solana;
    if (mint) solanaTokens.push({ mint, symbol: t.symbol, coinId: t.id, issuer: t.issuer_details?.id ?? null });
    if (xstockMint && t.issuer_details?.id === "xstocks-ecosystem") coinIdToMint[t.id] = xstockMint;
  }
  for (const m of cfg.extraMints ?? []) {
    if (!solanaTokens.some((t) => t.mint === m.mint)) solanaTokens.push({ mint: m.mint, symbol: m.symbol, coinId: null, issuer: m.issuer });
  }
  const pools: PoolRef[] = [];
  for (const t of solanaTokens) {
    try {
      const res = await cg.tokenPools("solana", t.mint);
      for (const p of res.data) {
        const reserve = num(p.attributes.reserve_in_usd);
        if (reserve !== null && reserve < 1000) continue;
        pools.push({ pool: p.attributes.address, name: p.attributes.name, dex: p.relationships?.dex?.data.id ?? null, mint: t.mint, reserveUsd: reserve });
      }
    } catch {
      // A mint without GeckoTerminal pools is normal for permissioned tokens.
    }
  }
  const md = detail.tokenized_market_data;
  const aggregate: QuoteRow | null = md
    ? {
        asset: cfg.asset,
        source: "rwa_aggregate",
        venue: "coingecko",
        instrument: cfg.rwaId,
        coinId: null,
        priceUsd: num(md.current_price),
        multiplier: null,
        weightBasis: null,
        weightUsd: null,
        volume24hUsd: num(md.total_volume),
        observedAt: date(md.last_updated),
        stale: false,
        anomaly: false,
        extra: { market_cap: md.market_cap ?? null, perps: detail.perps_market_data ?? null },
      }
    : null;
  return {
    state: {
      asset: cfg.asset,
      rwaId: cfg.rwaId,
      name: detail.name,
      kind: cfg.kind,
      treasuryEntity: cfg.treasuryEntity ?? null,
      treasuryCoin: cfg.treasuryCoin ?? null,
      solanaTokens,
      pools,
      coinIdToMint,
    },
    aggregate,
  };
}

/**
 * CEX/DEX tickers from /rwas/{id}/tickers already quote per share (UI amount): NVDAx tickers match
 * the NVDA perps while Solana pools quote per raw token (STRCx pool 103.4 = perp 92.9 x 1.114).
 * So ticker rows carry multiplier null and the mint multiplier only in extra.
 */
export function tickerRows(asset: AssetState, tickers: RwaTicker[], multiplierOf: (mint: string) => number | null): QuoteRow[] {
  return tickers.map((t) => {
    const up = num(t.cost_to_move_up_usd);
    const down = num(t.cost_to_move_down_usd);
    const depth = up !== null && down !== null ? Math.min(up, down) : (up ?? down);
    const mint = asset.coinIdToMint[t.coin_id];
    return {
      asset: asset.asset,
      source: "ticker",
      venue: t.market.identifier,
      instrument: `${t.base}/${t.target}`,
      coinId: t.coin_id,
      priceUsd: num(t.converted_last.usd),
      multiplier: null,
      weightBasis: "depth_2pct_usd",
      weightUsd: depth,
      volume24hUsd: num(t.converted_volume.usd),
      observedAt: date(t.last_traded_at ?? t.timestamp),
      stale: t.is_stale,
      anomaly: t.is_anomaly,
      extra: {
        market: t.market.name,
        mint_multiplier: mint ? multiplierOf(mint) : null,
        last: t.last,
        target_coin_id: t.target_coin_id ?? null,
        depth_up_usd: up,
        depth_down_usd: down,
        spread_pct: t.bid_ask_spread_percentage,
        last_fetch_at: t.last_fetch_at,
      },
    };
  });
}

export function perpRows(asset: string, perps: DerivativeTicker[]): QuoteRow[] {
  return perps.map((p) => ({
    asset,
    source: "perp",
    venue: p.exchange_id ?? p.market,
    instrument: p.symbol,
    coinId: null,
    priceUsd: num(p.price),
    multiplier: null,
    weightBasis: "open_interest_usd",
    weightUsd: num(p.open_interest),
    volume24hUsd: num(p.volume_24h),
    observedAt: date(p.last_traded_at),
    stale: false,
    anomaly: false,
    extra: { market: p.market, index: p.index, basis: p.basis, spread: p.spread, funding_rate: p.funding_rate, index_id: p.index_id },
  }));
}

export function poolRows(
  pools: OnchainPool[],
  refs: Map<string, { asset: string; mint: string }>,
  multiplierOf: (mint: string) => number | null,
  lastTradeAt: (pool: string) => Date | null,
): QuoteRow[] {
  const out: QuoteRow[] = [];
  for (const p of pools) {
    const a = p.attributes;
    const ref = refs.get(a.address);
    if (!ref) continue;
    const baseId = p.relationships?.base_token?.data.id ?? "";
    const isBase = baseId.endsWith(ref.mint);
    const price = num(isBase ? a.base_token_price_usd : a.quote_token_price_usd);
    const tx = a.transactions ?? {};
    const trades30 = (tx.m30?.buys ?? 0) + (tx.m30?.sells ?? 0);
    out.push({
      asset: ref.asset,
      source: "pool",
      venue: p.relationships?.dex?.data.id ?? "solana-dex",
      instrument: a.address,
      coinId: ref.mint,
      priceUsd: price,
      multiplier: multiplierOf(ref.mint),
      weightBasis: "reserve_usd",
      weightUsd: num(a.reserve_in_usd),
      volume24hUsd: num(a.volume_usd?.h24),
      observedAt: lastTradeAt(a.address),
      stale: trades30 === 0,
      anomaly: false,
      extra: {
        name: a.name,
        side: isBase ? "base" : "quote",
        trades_m5: (tx.m5?.buys ?? 0) + (tx.m5?.sells ?? 0),
        trades_m30: trades30,
        volume_m5: num(a.volume_usd?.m5),
        volume_h1: num(a.volume_usd?.h1),
      },
    });
  }
  return out;
}
