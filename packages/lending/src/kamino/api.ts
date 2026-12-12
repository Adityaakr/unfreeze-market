// Kamino public REST API: markets, reserve metrics, wallet obligations and loan history.
import { KAMINO_API } from "../config.js";
import { fetchJson } from "../rpc.js";

export interface KaminoApiMarket {
  lendingMarket: string;
  name: string;
  description: string;
  isPrimary: boolean;
  isCurated: boolean;
  lookupTable: string;
}

export interface KaminoReserveMetrics {
  reserve: string;
  liquidityToken: string;
  liquidityTokenMint: string;
  maxLtv: string;
  totalSupply: string;
  totalBorrow: string;
  totalSupplyUsd: string;
  totalBorrowUsd: string;
}

export interface KaminoReserveHistoryPoint {
  timestamp: string;
  metrics: {
    symbol: string;
    assetOraclePriceUSD: string;
    assetPriceUSD?: string;
    borrowTvl: string;
    depositTvl: string;
    liquidationThreshold: number;
    loanToValue: number;
    borrowFactor: number;
  };
}

export function getKaminoMarkets(): Promise<KaminoApiMarket[]> {
  return fetchJson(`${KAMINO_API}/v2/kamino-market`);
}

/** Markets whose name marks tokenized-stock collateral (xStocks, Opening Bell, single-stock). */
export async function findKaminoStockMarkets(): Promise<KaminoApiMarket[]> {
  const all = await getKaminoMarkets();
  return all.filter((m) => /xStocks|Opening Bell|STRCx/i.test(m.name));
}

export function getKaminoReserveMetrics(market: string): Promise<KaminoReserveMetrics[]> {
  return fetchJson(`${KAMINO_API}/kamino-market/${market}/reserves/metrics?env=mainnet-beta`);
}

export async function getKaminoReserveHistory(
  market: string,
  reserve: string,
  start: Date,
  end: Date,
  frequency: "hour" | "day" = "hour",
): Promise<KaminoReserveHistoryPoint[]> {
  const q = `env=mainnet-beta&start=${start.toISOString()}&end=${end.toISOString()}&frequency=${frequency}`;
  const res = await fetchJson<{ history: KaminoReserveHistoryPoint[] }>(
    `${KAMINO_API}/kamino-market/${market}/reserves/${reserve}/metrics/history?${q}`,
  );
  return res.history;
}

const samePrice = (a: string, b: string) => {
  const x = Number(a);
  const y = Number(b);
  return Math.abs(x - y) <= Math.max(Math.abs(x), Math.abs(y)) * 1e-9;
};

/**
 * When the oracle price last changed, from an hourly history plus the current on-chain price:
 * the first hour of the latest run of identical prices. If the current price already differs
 * from the latest point, the price moved within the last hour and `nowSec` is returned.
 * `null` if the history is empty. Pure.
 */
export function lastPriceChangeFromHistory(
  history: KaminoReserveHistoryPoint[],
  currentPrice?: string,
  nowSec = Math.floor(Date.now() / 1000),
): number | null {
  if (!history.length) return null;
  const sorted = [...history].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  const last = sorted[sorted.length - 1]!;
  if (currentPrice !== undefined && !samePrice(currentPrice, last.metrics.assetOraclePriceUSD))
    return nowSec;
  let firstSame = last;
  for (let i = sorted.length - 2; i >= 0; i--) {
    if (!samePrice(sorted[i]!.metrics.assetOraclePriceUSD, last.metrics.assetOraclePriceUSD)) break;
    firstSame = sorted[i]!;
  }
  return Math.floor(Date.parse(firstSame.timestamp) / 1000);
}

export interface KaminoApiObligation {
  obligationAddress: string;
  state: { owner: string; lendingMarket: string };
  refreshedStats: {
    loanToValue: string;
    liquidationLtv: string;
    userTotalDeposit: string;
    userTotalBorrow: string;
    userTotalBorrowBorrowFactorAdjusted: string;
    borrowLimit: string;
    borrowLiquidationLimit: string;
  };
  [k: string]: unknown;
}

/** A wallet's obligations in one market, as Kamino's API computes them. */
export function getKaminoWalletObligationsApi(
  market: string,
  wallet: string,
): Promise<KaminoApiObligation[]> {
  return fetchJson(
    `${KAMINO_API}/kamino-market/${market}/users/${wallet}/obligations?env=mainnet-beta`,
  );
}

export interface KaminoObligationHistoryPoint {
  timestamp: string;
  [k: string]: unknown;
}

/** Past health of one loan (used by replays). */
export async function getKaminoObligationHistory(
  market: string,
  obligation: string,
  start: Date,
  end: Date,
): Promise<KaminoObligationHistoryPoint[]> {
  const q = `env=mainnet-beta&start=${start.toISOString()}&end=${end.toISOString()}`;
  const res = await fetchJson<
    { history: KaminoObligationHistoryPoint[] } | KaminoObligationHistoryPoint[]
  >(`${KAMINO_API}/v2/kamino-market/${market}/obligations/${obligation}/metrics/history?${q}`);
  return Array.isArray(res) ? res : res.history;
}
