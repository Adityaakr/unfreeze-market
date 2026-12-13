import "server-only";
import { num } from "@unfreeze/coingecko";
import { CG_ASSETS, LOGO_COIN_IDS } from "./assets";
import { cgEnabled, cgSoft } from "./server";
import type { CgCategory, CgMarketContext, CgMarketRow } from "./types";

/** Categories that frame the tokenized-stock market, in display order. */
const CATEGORY_IDS = [
  "tokenized-stock",
  "xstocks-ecosystem",
  "ondo-tokenized-assets",
  "tokenized-exchange-traded-funds-etfs",
  "real-world-assets-rwa",
];
const STRIP_COINS = ["bitcoin", "solana", "ethereum", "usd-coin"] as const;
const RWA_WORDS = /(stock|rwa|real world|tokeniz|etf|equit|xstock|ondo)/i;

/** One CoinGecko call for all 13 collateral stocks: logo, aggregate price, changes and sparkline. */
export function loadMarketRows(): Promise<CgMarketRow[] | null> {
  return cgSoft("rwas-markets", 120, async (cg) => {
    const rows = await cg.rwasMarkets({
      ids: CG_ASSETS.map((a) => a.rwaId),
      sparkline: true,
      priceChangePercentage: ["1h", "24h", "7d"],
      perPage: 50,
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    return CG_ASSETS.map((a) => {
      const r = byId.get(a.rwaId);
      const m = r?.tokenized_market_data ?? null;
      return {
        rwaId: a.rwaId,
        ticker: a.ticker,
        symbol: a.symbol,
        name: a.name,
        kind: a.kind,
        image: r?.image ?? null,
        price: num(m?.current_price),
        marketCap: num(m?.market_cap),
        volume24h: num(m?.total_volume),
        change1h: num(m?.price_change_percentage_1h_in_currency),
        change24h: num(
          m?.price_change_percentage_24h_in_currency ?? m?.price_change_percentage_24h,
        ),
        change7d: num(m?.price_change_percentage_7d_in_currency),
        sparkline: (m?.sparkline_in_7d?.price ?? []).filter((x) => Number.isFinite(x)),
      };
    });
  });
}

/** Protocol and quote-token logos (Kamino, Jupiter, USDC, SOL…) keyed by our short name. */
export function loadProtocolLogos(): Promise<Record<string, string> | null> {
  return cgSoft("logos:coins", 3600, async (cg) => {
    const rows = await cg.coinsMarkets({ ids: Object.values(LOGO_COIN_IDS), perPage: 20 });
    const byId = new Map(rows.map((r) => [r.id, r.image]));
    const out: Record<string, string> = {};
    for (const [k, id] of Object.entries(LOGO_COIN_IDS)) {
      const img = byId.get(id);
      if (img) out[k] = img;
    }
    return out;
  });
}

/** Logos for every collateral symbol and protocol, for the Desk, Position and Lender screens. */
export async function loadLogos(): Promise<Record<string, string>> {
  const [rows, protocols] = await Promise.all([loadMarketRows(), loadProtocolLogos()]);
  const out: Record<string, string> = { ...(protocols ?? {}) };
  for (const r of rows ?? []) {
    if (!r.image) continue;
    out[r.symbol] = r.image;
    out[r.ticker] = r.image;
  }
  return out;
}

export async function loadMarketContext(): Promise<CgMarketContext> {
  const [coins, global, categories, trending, rows, logos] = await Promise.all([
    cgSoft("strip:coins", 60, async (cg) => {
      const r = await cg.coinsMarkets({ ids: [...STRIP_COINS], perPage: 10 });
      const by = new Map(r.map((x) => [x.id, x]));
      return STRIP_COINS.map((id) => {
        const x = by.get(id);
        return {
          id,
          symbol: (x?.symbol ?? id).toUpperCase(),
          price: num(x?.current_price),
          change24h: num(x?.price_change_percentage_24h),
          image: x?.image ?? null,
        };
      });
    }),
    cgSoft("global", 300, async (cg) => {
      const d = (await cg.global()).data;
      return {
        marketCap: num(d.total_market_cap?.usd),
        change24h: num(d.market_cap_change_percentage_24h_usd),
        volume24h: num(d.total_volume?.usd),
      };
    }),
    cgSoft("categories", 600, async (cg) => {
      const all = await cg.categories();
      const by = new Map(all.map((c) => [c.id, c]));
      return CATEGORY_IDS.flatMap((id): CgCategory[] => {
        const c = by.get(id);
        return c
          ? [
              {
                id,
                name: c.name,
                marketCap: num(c.market_cap),
                change24h: num(c.market_cap_change_24h),
                volume24h: num(c.volume_24h),
              },
            ]
          : [];
      });
    }),
    cgSoft("trending", 600, async (cg) => {
      const t = await cg.trending();
      return (t.categories ?? [])
        .filter((c) => RWA_WORDS.test(c.name))
        .slice(0, 4)
        .map((c) => ({
          name: c.name,
          change24h: num(c.data?.market_cap_change_percentage_24h?.usd),
        }));
    }),
    loadMarketRows(),
    loadLogos(),
  ]);
  return {
    fetchedAt: new Date().toISOString(),
    enabled: cgEnabled(),
    coins: coins ?? [],
    global,
    categories: categories ?? [],
    trendingCategories: trending ?? [],
    rows: rows ?? [],
    logos,
  };
}
