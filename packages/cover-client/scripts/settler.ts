// The settler: posts the mainnet lending oracle's price for a series on devnet
// (stated trust; production would read the oracle account on chain).
//   pnpm --filter @unfreeze/cover-client devnet:settler freeze NVDA     # reference close
//   pnpm --filter @unfreeze/cover-client devnet:settler settle NVDA     # first price after the open
//   ... freeze NVDA --price 182.35                                      # manual override
// Without --price it reads Kamino's xStocks market reserve for <STOCK>x on mainnet
// (@unfreeze/lending) and uses its per-share oracle price.
import { address, type Address } from "@solana/kit";
import { getKaminoOracleReadings, KAMINO_STOCK_MARKETS } from "@unfreeze/lending";

import { fetchSeries, getMarkFreezeInstruction, getSettleSeriesInstruction } from "../src";
import { sendInstructions } from "../src/server";
import { clients, explorer, fmtUsd6, parseUsd6, readDeployment, settlerSigner } from "./env";

async function oraclePrice(stock: string): Promise<{ price: bigint; source: string; lastChange: number | null }> {
  const market = KAMINO_STOCK_MARKETS.find((m) => m.kind === "xstocks");
  if (!market) throw new Error("no Kamino xStocks market in @unfreeze/lending config");
  const readings = await getKaminoOracleReadings(market.address);
  const r = readings.find((x) => x.symbol.toUpperCase() === `${stock}X`);
  if (!r) throw new Error(`no ${stock}x reserve in ${market.name}`);
  // Round half up to 6 decimals.
  const [i = "0", f = ""] = r.pricePerShareUsd.split(".");
  let micro = BigInt(i) * 1_000_000n + BigInt((f + "0000000").slice(0, 6));
  if (Number(f[6] ?? "0") >= 5) micro += 1n;
  return { price: micro, source: `Kamino ${market.name} reserve ${r.reserve} (${r.symbol}, mode ${r.mode})`, lastChange: r.lastPriceChangeTs };
}

async function main() {
  const [action, target, ...rest] = process.argv.slice(2);
  if ((action !== "freeze" && action !== "settle") || !target) throw new Error("usage: settler.ts freeze|settle STOCK|SERIES [--price USD] [--force]");
  const d = readDeployment();
  const entry = [...d.series].reverse().find((s) => s.address === target || s.stock === target.toUpperCase());
  const seriesAddr: Address = entry ? address(entry.address) : address(target);
  const c = clients();
  const series = await fetchSeries(c.rpc, seriesAddr);
  if (!series) throw new Error(`series ${seriesAddr} not found`);
  const pi = rest.indexOf("--price");
  const force = rest.includes("--force");
  let price: bigint;
  if (pi >= 0) {
    price = parseUsd6(rest[pi + 1] ?? "");
    console.log(`${series.stock}: manual price ${fmtUsd6(price)}`);
  } else {
    const o = await oraclePrice(series.stock);
    price = o.price;
    console.log(`${series.stock}: ${fmtUsd6(price)} from ${o.source}, last change ${o.lastChange ? new Date(o.lastChange * 1000).toISOString() : "unknown"}`);
    if (action === "settle" && !force && (o.lastChange === null || o.lastChange < Number(series.settleTs))) {
      throw new Error("the oracle has not printed a price since the open yet; rerun later or pass --force");
    }
  }
  const settler = await settlerSigner();
  const pool = address(d.pool);
  const ix =
    action === "freeze"
      ? getMarkFreezeInstruction({ settler: settler.address, pool, series: seriesAddr, referenceClose: price })
      : getSettleSeriesInstruction({ settler: settler.address, pool, series: seriesAddr, settlementPrice: price });
  console.log(`${action}: ${explorer(await sendInstructions(c, settler, [ix]))}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
