// Daily stock bars from Yahoo Finance's public chart endpoint (query1.finance.yahoo.com/v8/finance/chart).
// Chosen because it is free, needs no key, and carries split and dividend events (Stooq's CSV
// download now sits behind a browser proof-of-work check). Raw bars stay in research/.cache;
// only derived numbers (gap ratios, dates, summary statistics) are committed.
import { fetchJsonCached } from "./common.ts";
import { nyParts } from "./time.ts";

export const BAR_SOURCE = {
  name: "Yahoo Finance chart API (daily bars, split-adjusted open/close, dividend events)",
  url: "https://query1.finance.yahoo.com/v8/finance/chart/{TICKER}?interval=1d&events=div,split",
  note: "Free public endpoint, no key. Only derived ratios and statistics are committed; raw prices are not republished.",
};

export interface Bar {
  date: string; // NY trading date
  open: number;
  high: number;
  low: number;
  close: number;
  /** Cash dividend whose ex-date is this trading day (split-adjusted), else 0. */
  div: number;
}

interface YahooChart {
  chart: {
    result: Array<{
      timestamp: number[];
      events?: { dividends?: Record<string, { amount: number; date: number }> };
      indicators: { quote: Array<{ open: (number | null)[]; high: (number | null)[]; low: (number | null)[]; close: (number | null)[] }> };
    }> | null;
    error: unknown;
  };
}

export const BARS_FROM = "2016-01-01";

export async function loadBars(ticker: string, opts: { refresh?: boolean } = {}): Promise<Bar[]> {
  const p1 = Math.floor(Date.parse(`${BARS_FROM}T00:00:00Z`) / 1000);
  // A fixed end keeps the cache key stable for a run; refresh with RESEARCH_REFRESH=1.
  const p2 = Math.floor(Date.parse("2027-01-01T00:00:00Z") / 1000);
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?period1=${p1}&period2=${p2}&interval=1d&events=div%2Csplit&includePrePost=false`;
  const json = await fetchJsonCached<YahooChart>(url, {
    cacheKey: `yahoo/${ticker}-1d`,
    headers: { "user-agent": "Mozilla/5.0 (research script)" },
    minIntervalMs: 500,
    refresh: opts.refresh || process.env.RESEARCH_REFRESH === "1",
  });
  const r = json.chart.result?.[0];
  if (!r) throw new Error(`no bars for ${ticker}`);
  const q = r.indicators.quote[0];
  if (!q) throw new Error(`no quote block for ${ticker}`);
  const divByDate = new Map<string, number>();
  for (const d of Object.values(r.events?.dividends ?? {})) {
    const date = nyParts(d.date * 1000).date;
    divByDate.set(date, (divByDate.get(date) ?? 0) + d.amount);
  }
  const bars: Bar[] = [];
  r.timestamp.forEach((ts, i) => {
    const open = q.open[i];
    const close = q.close[i];
    const high = q.high[i];
    const low = q.low[i];
    if (open == null || close == null || high == null || low == null || !(open > 0) || !(close > 0)) return;
    const date = nyParts(ts * 1000).date;
    bars.push({ date, open, high, low, close, div: divByDate.get(date) ?? 0 });
  });
  // Drop a same-day duplicate (Yahoo sometimes appends the live day twice).
  return bars.filter((b, i) => i === 0 || b.date !== bars[i - 1]?.date);
}
