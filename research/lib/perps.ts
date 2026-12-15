// Stock-perp and index-futures candles straight from the venues that the live shadow price reads
// through CoinGecko (CoinGecko keeps no perp history). Public endpoints, no key. Raw candles stay
// in research/.cache; only ratios and scores derived from them are committed.
import { fetchJsonCached } from "./common.ts";
import { HOUR } from "./time.ts";

/** Candles keyed by the instant they END, so a lookup at a horizon never reads past it. */
export type CandleMap = Map<number, { close: number; volumeUsd: number }>;

export interface PerpVenue {
  venue: "bitget" | "binance" | "bybit" | "hyperliquid";
  symbol: string;
  candles: CandleMap;
}

const DAY = 24 * HOUR;
const key = (...p: Array<string | number>) =>
  `perps/${p.join("-").replace(/[^A-Za-z0-9._-]/g, "_")}`;

/** Fixed page starts, so cache keys repeat across runs. Pages that end after `toMs` are cut. */
function pages(fromMs: number, toMs: number, hours: number): Array<[number, number]> {
  const span = hours * HOUR;
  const out: Array<[number, number]> = [];
  for (let s = Math.floor(fromMs / span) * span; s < toMs; s += span)
    out.push([s, Math.min(s + span, toMs)]);
  return out;
}

function put(
  m: CandleMap,
  startMs: number,
  stepMs: number,
  close: number,
  volumeUsd: number,
  toMs: number,
) {
  const end = startMs + stepMs;
  if (end <= toMs && close > 0) m.set(end, { close, volumeUsd: volumeUsd > 0 ? volumeUsd : 0 });
}

async function bitget(t: string, fromMs: number, toMs: number): Promise<CandleMap> {
  const m: CandleMap = new Map();
  for (const [s, e] of pages(fromMs, toMs, 200)) {
    const r = await fetchJsonCached<{ data?: string[][] }>(
      `https://api.bitget.com/api/v2/mix/market/history-candles?symbol=${t}USDT&productType=usdt-futures&granularity=1H&limit=200&startTime=${s}&endTime=${e}`,
      { cacheKey: key("bitget", t, s, e) },
    );
    for (const c of r.data ?? []) put(m, +c[0]!, HOUR, +c[4]!, +c[6]!, toMs);
  }
  return m;
}

async function binance(t: string, fromMs: number, toMs: number): Promise<CandleMap> {
  const m: CandleMap = new Map();
  for (const [s, e] of pages(fromMs, toMs, 1000)) {
    const r = await fetchJsonCached<Array<Array<string | number>>>(
      `https://fapi.binance.com/fapi/v1/klines?symbol=${t}USDT&interval=1h&limit=1000&startTime=${s}&endTime=${e - 1}`,
      { cacheKey: key("binance", t, s, e), minIntervalMs: 200 },
    );
    for (const c of r) put(m, +c[0]!, HOUR, +c[4]!, +c[7]!, toMs);
  }
  return m;
}

async function bybit(t: string, fromMs: number, toMs: number): Promise<CandleMap> {
  const m: CandleMap = new Map();
  for (const [s, e] of pages(fromMs, toMs, 1000)) {
    const r = await fetchJsonCached<{ result?: { list?: string[][] } }>(
      `https://api.bybit.com/v5/market/kline?category=linear&symbol=${t}USDT&interval=60&limit=1000&start=${s}&end=${e - 1}`,
      { cacheKey: key("bybit", t, s, e) },
    );
    for (const c of r.result?.list ?? []) put(m, +c[0]!, HOUR, +c[4]!, +c[6]!, toMs);
  }
  return m;
}

/** Hyperliquid serves the last 5,000 candles of an interval: 1h since 21 May 2026, 4h before it. */
async function hyperliquid(t: string, fromMs: number, toMs: number): Promise<CandleMap> {
  const m: CandleMap = new Map();
  const get = (interval: "1h" | "4h") =>
    fetchJsonCached<Array<{ t: number; c: string; v: string }>>(
      "https://api.hyperliquid.xyz/info",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type: "candleSnapshot",
          req: { coin: `xyz:${t}`, interval, startTime: fromMs, endTime: toMs },
        }),
        cacheKey: key("hyperliquid", t, interval, fromMs, toMs),
      },
    );
  const h1 = await get("1h");
  const first = h1.length ? Math.min(...h1.map((c) => c.t)) : toMs;
  for (const c of await get("4h"))
    if (c.t + 4 * HOUR <= first) put(m, c.t, 4 * HOUR, +c.c, +c.v * +c.c, toMs);
  for (const c of h1) put(m, c.t, HOUR, +c.c, +c.v * +c.c, toMs);
  return m;
}

/** No contract on the same share (xyz lists index perps, not SPY or QQQ). */
const NO_HYPERLIQUID = new Set(["SPY", "QQQ"]);
/** First month each venue could have candles, to skip empty pages. */
const VENUE_FROM = { bitget: "2025-08-01", binance: "2026-01-01", bybit: "2026-04-01" } as const;

export async function loadPerps(ticker: string, toMs: number): Promise<PerpVenue[]> {
  const from = (d: string) => Date.parse(`${d}T00:00:00Z`);
  const out: PerpVenue[] = [
    {
      venue: "bitget",
      symbol: `${ticker}USDT`,
      candles: await bitget(ticker, from(VENUE_FROM.bitget), toMs),
    },
    {
      venue: "binance",
      symbol: `${ticker}USDT`,
      candles: await binance(ticker, from(VENUE_FROM.binance), toMs),
    },
    {
      venue: "bybit",
      symbol: `${ticker}USDT`,
      candles: await bybit(ticker, from(VENUE_FROM.bybit), toMs),
    },
  ];
  if (!NO_HYPERLIQUID.has(ticker))
    out.push({
      venue: "hyperliquid",
      symbol: `xyz:${ticker}`,
      candles: await hyperliquid(ticker, from("2025-10-01"), toMs),
    });
  return out.filter((v) => v.candles.size);
}

/** Close of the last candle with trades that ended at `endMs`, or up to `maxAgeH` hours before. */
export function closeAt(m: CandleMap, endMs: number, maxAgeH: number): number | null {
  for (let k = 0; k <= maxAgeH; k++) {
    const c = m.get(endMs - k * HOUR);
    if (c && c.volumeUsd > 0) return c.close;
  }
  return null;
}

/** Median daily volume (USD) over the seven days before `endMs`; null with under three days. */
export function dailyVolumeUsd(m: CandleMap, endMs: number): number | null {
  const days: number[] = [];
  for (let d = 0; d < 7; d++) {
    let v = 0;
    let n = 0;
    for (let t = endMs - d * DAY; t > endMs - (d + 1) * DAY; t -= HOUR) {
      const c = m.get(t);
      if (c) {
        v += c.volumeUsd;
        n++;
      }
    }
    if (n) days.push(v);
  }
  if (days.length < 3) return null;
  days.sort((a, b) => a - b);
  const k = days.length >> 1;
  return days.length % 2 ? days[k]! : (days[k - 1]! + days[k]!) / 2;
}

/** Nasdaq-100 futures, hourly, from Yahoo (about 730 days back). */
export async function loadNasdaqFutures(fromMs: number, toMs: number): Promise<CandleMap> {
  const r = await fetchJsonCached<{
    chart: {
      result: Array<{
        timestamp: number[];
        indicators: { quote: Array<{ close: Array<number | null> }> };
      }>;
    };
  }>(
    `https://query1.finance.yahoo.com/v8/finance/chart/NQ=F?interval=1h&period1=${fromMs / 1000}&period2=${toMs / 1000}`,
    { headers: { "user-agent": "Mozilla/5.0" }, cacheKey: key("yahoo-nq", fromMs, toMs) },
  );
  const m: CandleMap = new Map();
  const res = r.chart.result[0]!;
  res.timestamp.forEach((t, i) => {
    const c = res.indicators.quote[0]!.close[i];
    // Yahoo leaves futures volume empty on many bars; a bar with a close did trade.
    if (c && (t * 1000) % HOUR === 0) put(m, t * 1000, HOUR, c, 1, toMs);
  });
  return m;
}
