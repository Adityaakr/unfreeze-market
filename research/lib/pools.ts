// Solana pools of each wrapper and their candle history, from CoinGecko onchain endpoints.
import type { Asset } from "./assets.ts";
import { cg } from "./common.ts";
import { HOUR, MINUTE } from "./time.ts";
import { weightedQuantile } from "./stats.ts";

/** Quote tokens accepted for a price source (meme pairs against the wrapper are excluded). */
const QUOTES: Record<string, string> = {
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: "USDC",
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: "USDT",
  So11111111111111111111111111111111111111112: "SOL",
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo": "PYUSD",
  "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH": "USDG",
};

export const MIN_RESERVE_USD = 25_000;
export const RESERVE_CAP_USD = 2_000_000;

export interface Pool {
  address: string;
  name: string;
  dex: string;
  quote: string;
  reserveUsd: number;
  /** Weight in the shadow median: reserve in USD capped at $2M (spec). */
  weight: number;
  createdAt: string;
}

interface PoolsResponse {
  data: Array<{
    attributes: { address: string; name: string; reserve_in_usd: string | null; pool_created_at: string };
    relationships: { dex: { data: { id: string } }; base_token: { data: { id: string } }; quote_token: { data: { id: string } } };
  }>;
}

export async function loadPools(a: Asset, max = 8): Promise<Pool[]> {
  const res = await cg<PoolsResponse>(`/onchain/networks/solana/tokens/${a.mint}/pools?page=1`);
  const pools: Pool[] = [];
  for (const p of res.data) {
    const base = p.relationships.base_token.data.id.replace(/^solana_/, "");
    const quote = p.relationships.quote_token.data.id.replace(/^solana_/, "");
    const other = base === a.mint ? quote : quote === a.mint ? base : null;
    if (!other || !(other in QUOTES)) continue;
    const reserveUsd = Number(p.attributes.reserve_in_usd ?? 0);
    if (!(reserveUsd >= MIN_RESERVE_USD)) continue;
    pools.push({
      address: p.attributes.address,
      name: p.attributes.name,
      dex: p.relationships.dex.data.id,
      quote: QUOTES[other] as string,
      reserveUsd,
      weight: Math.min(reserveUsd, RESERVE_CAP_USD),
      createdAt: p.attributes.pool_created_at,
    });
  }
  return pools.sort((x, y) => y.reserveUsd - x.reserveUsd).slice(0, max);
}

/** [tsSeconds, open, high, low, close, volumeUsd], ascending. */
export type Candle = [number, number, number, number, number, number];

interface OhlcvResponse {
  data?: { attributes?: { ohlcv_list?: Candle[] } };
}

/**
 * Candles of a pool priced in USD per wrapper token, between fromMs and toMs, paging backwards
 * with before_timestamp (1000 candles a call). Candles are sparse: no row for an empty interval.
 */
export async function loadCandles(
  pool: string,
  mint: string,
  timeframe: "hour" | "minute",
  fromMs: number,
  toMs: number,
  aggregate = 1,
): Promise<Candle[]> {
  const step = (timeframe === "hour" ? HOUR : MINUTE) * aggregate;
  const out = new Map<number, Candle>();
  let before = Math.floor(toMs / 1000);
  // Align page boundaries so cache keys repeat across runs.
  const pageSpan = Math.floor((1000 * step) / 1000);
  before = Math.ceil(before / pageSpan) * pageSpan;
  while (before * 1000 > fromMs) {
    // A page that ends within the last three days may have been cached before its candles existed.
    const res = await cg<OhlcvResponse>(
      `/onchain/networks/solana/pools/${pool}/ohlcv/${timeframe}?aggregate=${aggregate}&before_timestamp=${before}&limit=1000&currency=usd&token=${mint}`,
      { refresh: before * 1000 > Date.now() - 3 * 86_400_000 },
    );
    const rows = res.data?.attributes?.ohlcv_list ?? [];
    for (const r of rows) out.set(r[0], r);
    before -= pageSpan;
    if (!rows.length && before * 1000 < fromMs - 30 * 86_400_000) break;
  }
  return [...out.values()].filter((c) => c[0] * 1000 >= fromMs && c[0] * 1000 < toMs).sort((x, y) => x[0] - y[0]);
}

export interface PoolSeries {
  pool: Pool;
  /** candle start (s) -> close */
  close: Map<number, number>;
  low: Map<number, number>;
  high: Map<number, number>;
  volume: Map<number, number>;
  /** Candle prices dropped as anomalous by the Hampel filter. */
  dropped: number;
}

/**
 * Anomaly filter on one pool's candles (the spec drops quotes flagged anomalous). Each close is
 * compared with the median close of its 3 neighbours on each side; a close more than
 * max(3%, 5 x MAD) away (in log terms) is dropped, and a low or high more than max(5%, 8 x MAD)
 * away is dropped. Sustained moves pass because the median follows them; single bad prints in thin
 * pools do not.
 */
export function hampel(candles: Candle[], k = 3) {
  const close = new Map<number, number>();
  const low = new Map<number, number>();
  const high = new Map<number, number>();
  let dropped = 0;
  const lc = candles.map((c) => Math.log(c[4]));
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i] as Candle;
    const win: number[] = [];
    for (let j = Math.max(0, i - k); j <= Math.min(candles.length - 1, i + k); j++) if (j !== i) win.push(lc[j] as number);
    if (win.length < 2) {
      close.set(c[0], c[4]);
      low.set(c[0], c[3]);
      high.set(c[0], c[2]);
      continue;
    }
    win.sort((x, y) => x - y);
    const m = win[Math.floor(win.length / 2)] as number;
    const devs = win.map((x) => Math.abs(x - m)).sort((x, y) => x - y);
    const mad = 1.4826 * (devs[Math.floor(devs.length / 2)] as number);
    if (Math.abs(Math.log(c[4]) - m) <= Math.max(0.03, 5 * mad)) close.set(c[0], c[4]);
    else dropped++;
    if (Math.abs(Math.log(c[3]) - m) <= Math.max(0.05, 8 * mad)) low.set(c[0], c[3]);
    else dropped++;
    if (Math.abs(Math.log(c[2]) - m) <= Math.max(0.05, 8 * mad)) high.set(c[0], c[2]);
    else dropped++;
  }
  return { close, low, high, dropped };
}

export async function loadPoolSeries(a: Asset, pools: Pool[], timeframe: "hour" | "minute", fromMs: number, toMs: number): Promise<PoolSeries[]> {
  const out: PoolSeries[] = [];
  for (const pool of pools) {
    const created = Date.parse(pool.createdAt);
    if (created > toMs) continue;
    const candles = await loadCandles(pool.address, a.mint, timeframe, Math.max(fromMs, created - HOUR), toMs);
    const clean = hampel(candles);
    out.push({
      pool,
      close: clean.close,
      low: clean.low,
      high: clean.high,
      volume: new Map(candles.map((c) => [c[0], c[5]])),
      dropped: clean.dropped,
    });
  }
  return out;
}

/**
 * Token-market shadow proxy for one candle: reserve-weighted median of the closes of every pool
 * that traded in that candle (a pool with no trade in the interval is stale and dropped).
 */
export function shadowAt(series: PoolSeries[], ts: number, field: "close" | "low" | "high" = "close"): { price: number; sources: number } | null {
  const vals: number[] = [];
  const ws: number[] = [];
  for (const s of series) {
    const v = s[field].get(ts);
    if (v != null && v > 0) {
      vals.push(v);
      ws.push(s.pool.weight);
    }
  }
  if (!vals.length) return null;
  return { price: weightedQuantile(vals, ws, 0.5), sources: vals.length };
}
