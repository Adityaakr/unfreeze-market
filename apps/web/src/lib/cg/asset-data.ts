import "server-only";
import {
  mapCandles,
  mapHolders,
  mapNews,
  mapPools,
  mapRwa,
  mapTokenInfo,
  mapTrades,
  mapTreasury,
  summarizePerps,
} from "@unfreeze/coingecko";
import { freezeWindowsBetween } from "@unfreeze/engine";
import type { CgAsset } from "./assets";
import { cgEnabled, cgSoft } from "./server";
import type { CgAssetBundle, CgChart, CgPool } from "./types";

const NET = "solana";
/** 15-minute candles, 1000 of them: about ten days, so the last full weekend is always in view. */
const CANDLE_AGG = 15;
const CANDLE_LIMIT = 1000;

export const TTL = {
  rwa: 120,
  perps: 60,
  pools: 120,
  ohlcv: 120,
  trades: 30,
  info: 1800,
  holders: 1800,
  treasury: 900,
  price: 30,
  news: 900,
  rwaChart: 600,
} as const;

export function loadPools(a: CgAsset): Promise<CgPool[] | null> {
  return cgSoft(`pools:${a.mint}`, TTL.pools, async (cg) =>
    mapPools((await cg.tokenPools(NET, a.mint)).data, 10),
  );
}

async function loadChart(a: CgAsset, pools: CgPool[] | null): Promise<CgChart | null> {
  // Candles are in the pool's base token, so use the deepest pool where the stock is the base.
  const top = pools?.find((p) => p.baseMint === a.mint) ?? null;
  const [candles, agg] = await Promise.all([
    top
      ? cgSoft(`ohlcv:${top.address}`, TTL.ohlcv, async (cg) =>
          mapCandles(
            await cg.poolOhlcv(NET, top.address, "minute", {
              aggregate: CANDLE_AGG,
              limit: CANDLE_LIMIT,
              currency: "usd",
            }),
          ),
        )
      : Promise.resolve(null),
    cgSoft(`rwachart:${a.rwaId}`, TTL.rwaChart, async (cg) => {
      const r = await cg.rwaMarketChart(a.rwaId, { days: 10 });
      return (r.tokenized_prices ?? []).map(
        ([ms, p]) => [Math.floor(ms / 1000), p] as [number, number],
      );
    }),
  ]);
  if (!candles?.length && !agg?.length) return null;
  const xs = [...(candles ?? []).map((c) => c.t), ...(agg ?? []).map((p) => p[0])];
  const from = Math.min(...xs);
  const to = Math.max(...xs);
  // Windows that started before the range but are still open in it count too.
  const freezes = freezeWindowsBetween(from - 4 * 86_400, to)
    .filter((w) => w.t2 > from)
    .map((w) => ({ start: w.freezeStart, t1: w.t1, t2: w.t2 }));
  return {
    pool: top ? { address: top.address, name: top.name, dex: top.dex } : null,
    candles: candles ?? [],
    aggregate: agg ?? [],
    freezes,
  };
}

/**
 * Everything CoinGecko knows about one collateral stock, each section fetched and cached on its own
 * so one slow or failed endpoint only blanks its own panel.
 */
export async function loadCgAsset(a: CgAsset): Promise<CgAssetBundle> {
  const pools = loadPools(a);
  const [rwa, perps, poolRows, trades, facts, holders, treasury, news] = await Promise.all([
    cgSoft(`rwa:${a.rwaId}`, TTL.rwa, async (cg) => mapRwa(await cg.rwa(a.rwaId), a.mint)),
    cgSoft(`perps:${a.rwaId}`, TTL.perps, async (cg) =>
      summarizePerps(await cg.derivatives({ rwaIds: [a.rwaId] }), 12),
    ),
    pools,
    cgSoft(`trades:${a.mint}`, TTL.trades, async (cg) =>
      mapTrades((await cg.tokenTrades(NET, a.mint)).data, a.mint, 60),
    ),
    cgSoft(`info:${a.mint}`, TTL.info, async (cg) =>
      mapTokenInfo(await cg.onchainTokenInfo(NET, a.mint)),
    ),
    cgSoft(`holders:${a.mint}`, TTL.holders, async (cg) =>
      mapHolders(await cg.tokenTopHolders(NET, a.mint), {}, 10),
    ),
    a.treasury
      ? cgSoft(`treasury:${a.treasury.entity}`, TTL.treasury, async (cg) => {
          const t = a.treasury!;
          const [e, px] = await Promise.all([
            cg.publicTreasury(t.entity),
            cg.simplePrice([t.coin]),
          ]);
          return mapTreasury(e, t.coin, px[t.coin]?.usd ?? null);
        })
      : Promise.resolve(null),
    a.coinId
      ? cgSoft(`news:${a.coinId}`, TTL.news, async (cg) =>
          mapNews(await cg.news({ coinId: a.coinId!, perPage: 8 }), 6),
        )
      : Promise.resolve(null),
  ]);
  const chart = await loadChart(a, poolRows);
  return {
    symbol: a.symbol,
    ticker: a.ticker,
    rwaId: a.rwaId,
    mint: a.mint,
    fetchedAt: new Date().toISOString(),
    enabled: cgEnabled(),
    rwa,
    perps,
    pools: poolRows,
    chart,
    trades,
    facts,
    holders,
    treasury,
    news,
  };
}

/** Only the price chart (deepest pool candles and the tokenized aggregate), for the asset page. */
export async function loadCgChart(a: CgAsset): Promise<CgChart | null> {
  return loadChart(a, await loadPools(a));
}
