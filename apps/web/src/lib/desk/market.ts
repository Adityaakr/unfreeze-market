import "server-only";
import { loadMarketContext } from "@/lib/cg/market";

/**
 * CoinGecko market context for the Desk, slimmed for the client: per-stock tokenized price change,
 * market cap, volume and a 7-day sparkline (/rwas/markets), plus the tokenized-stock categories
 * (/coins/categories). Null fields render a dash. Live CoinGecko in both modes; without a key
 * every field is null.
 */
export interface DeskMarketRow {
  price: number | null;
  change24h: number | null;
  change7d: number | null;
  marketCap: number | null;
  volume24h: number | null;
  spark: number[];
}

export interface DeskMarket {
  fetchedAt: string;
  enabled: boolean;
  rows: Record<string, DeskMarketRow>;
  categories: {
    id: string;
    name: string;
    marketCap: number | null;
    change24h: number | null;
    volume24h: number | null;
  }[];
}

function thin(xs: number[], n = 42): number[] {
  if (xs.length <= n) return xs;
  const step = (xs.length - 1) / (n - 1);
  return Array.from({ length: n }, (_, i) => xs[Math.round(i * step)]!);
}

export async function loadDeskMarket(): Promise<DeskMarket> {
  try {
    const c = await loadMarketContext();
    return {
      fetchedAt: c.fetchedAt,
      enabled: c.enabled,
      rows: Object.fromEntries(
        c.rows.map((r) => [
          r.ticker,
          {
            price: r.price,
            change24h: r.change24h,
            change7d: r.change7d,
            marketCap: r.marketCap,
            volume24h: r.volume24h,
            spark: thin(r.sparkline),
          },
        ]),
      ),
      categories: c.categories,
    };
  } catch {
    return { fetchedAt: new Date().toISOString(), enabled: false, rows: {}, categories: [] };
  }
}
