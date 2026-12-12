// Server-only: the lending market's mainnet oracle price per share, through
// @unfreeze/lending. Kamino's xStocks market reserve for <STOCK>x.
import { getKaminoOracleReadings, KAMINO_STOCK_MARKETS } from "@unfreeze/lending";

import type { OraclePrice } from "./keeper";

/** "127.4712345" -> 127_471_235n (USD with 6 decimals, half up). */
export function usdToMicro(s: string): bigint {
  const [i = "0", f = ""] = s.split(".");
  let micro = BigInt(i) * 1_000_000n + BigInt((f + "000000").slice(0, 6));
  if (Number(f[6] ?? "0") >= 5) micro += 1n;
  return micro;
}

export async function readKaminoPrices(stocks: string[]): Promise<Map<string, OraclePrice | null>> {
  const market = KAMINO_STOCK_MARKETS.find((m) => m.kind === "xstocks");
  if (!market) throw new Error("no Kamino xStocks market in @unfreeze/lending config");
  const readings = await getKaminoOracleReadings(market.address);
  const out = new Map<string, OraclePrice | null>();
  for (const stock of stocks) {
    const r = readings.find((x) => x.symbol.toUpperCase() === `${stock.toUpperCase()}X`);
    out.set(
      stock,
      r
        ? {
            price: usdToMicro(r.pricePerShareUsd),
            publishedAt: r.lastRefreshTs,
            lastChangeAt: r.lastPriceChangeTs,
            source: `Kamino ${market.name} reserve ${r.reserve} (${r.symbol}, ${r.mode})`,
          }
        : null,
    );
  }
  return out;
}
