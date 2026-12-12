// Kamino public API reads used by the replays (reserve history: oracle price in use, totals).
import { fetchJsonCached } from "./common.ts";

export const KAMINO_API = "https://api.kamino.finance";

export const KAMINO_MARKETS = {
  xstocks: { market: "5wJeMrUYECGq41fxRESKALVcHnNX26TAWy4W98yULsua", name: "Kamino xStocks Market", nvdaxReserve: "7B66Az3tJhAo4bLkX8PzTixQ9ZGyHkkjxfVLhF26sP5q" },
  sentora: { market: "8BNUWRSibVasaAmhYpBCFpGgMisGKfVAf9ho3Cmf6vjr", name: "Kamino Sentora xStocks Market", nvdaxReserve: "4WqQtjQbewk7ptnXsX3E3Tf3M4pa9YiBsgAqjsJDkspH" },
} as const;

export interface ReservePoint {
  t: string; // ISO hour
  /** Price the reserve uses (USD per token, the oracle price after Kamino's own processing). */
  price: number;
  /** Raw oracle price field, when present. */
  oraclePrice: number | null;
  depositTvl: number;
  borrowTvl: number;
  totalSupply: number; // tokens
  totalBorrows: number; // tokens
  loanToValue: number;
  liquidationThreshold: number;
  minLiquidationBonus: number | null;
  maxLiquidationBonus: number | null;
}

interface ReserveHistoryResponse {
  reserve: string;
  history: Array<{ timestamp: string; metrics: Record<string, unknown> }>;
}

const num = (v: unknown): number => (v == null ? NaN : Number(v));

/** Hourly reserve history between two ISO instants. */
export async function reserveHistory(market: string, reserve: string, startIso: string, endIso: string): Promise<ReservePoint[]> {
  const url = `${KAMINO_API}/kamino-market/${market}/reserves/${reserve}/metrics/history?env=mainnet-beta&start=${startIso}&end=${endIso}&frequency=hour`;
  const res = await fetchJsonCached<ReserveHistoryResponse>(url, { cacheKey: `kamino/reserve-${reserve}-${startIso}-${endIso}`.replace(/[:.]/g, "") });
  return res.history.map((h) => {
    const m = h.metrics;
    return {
      t: h.timestamp,
      price: num(m.assetPriceUSD),
      oraclePrice: m.assetOraclePriceUSD == null ? null : num(m.assetOraclePriceUSD),
      depositTvl: num(m.depositTvl),
      borrowTvl: num(m.borrowTvl),
      totalSupply: num(m.totalSupply),
      totalBorrows: num(m.totalBorrows),
      loanToValue: num(m.loanToValue),
      liquidationThreshold: num(m.liquidationThreshold),
      minLiquidationBonus: m.minLiquidationBonus == null ? null : num(m.minLiquidationBonus),
      maxLiquidationBonus: m.maxLiquidationBonus == null ? null : num(m.maxLiquidationBonus),
    };
  });
}

/** First and last hour of the longest run of an unchanged price (the freeze as the market saw it). */
export function frozenRun(points: ReservePoint[]): { from: string; to: string; price: number; hours: number } | null {
  let best: { from: string; to: string; price: number; hours: number } | null = null;
  let i = 0;
  while (i < points.length) {
    let j = i;
    while (j + 1 < points.length && points[j + 1]!.price === points[i]!.price) j++;
    const hours = j - i + 1;
    if (!best || hours > best.hours) best = { from: points[i]!.t, to: points[j]!.t, price: points[i]!.price, hours };
    i = j + 1;
  }
  return best;
}
