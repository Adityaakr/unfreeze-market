// The settler: posts the mainnet lending oracle's price for a series on devnet
// (stated trust; production would read the oracle account on chain).
//   pnpm --filter @unfreeze/cover-client devnet:settler freeze NVDA     # reference close
//   pnpm --filter @unfreeze/cover-client devnet:settler settle NVDA     # first price after the open
//   ... freeze NVDA --price 182.35                                      # manual override
// Without --price it reads Kamino's xStocks market reserve for <STOCK>x on mainnet
// (@unfreeze/lending) and uses its per-share oracle price. devnet:keeper does this on a loop.
import { address, type Address } from "@solana/kit";

import { fetchSeries, getMarkFreezeInstruction, getSettleSeriesInstruction } from "../src";
import { readKaminoPrices } from "../src/oracle";
import { sendInstructions } from "../src/server";
import { clients, explorer, fmtUsd6, parseUsd6, readDeployment, settlerSigner } from "./env";

async function oraclePrice(stock: string) {
  const p = (await readKaminoPrices([stock])).get(stock);
  if (!p) throw new Error(`no ${stock}x reserve in Kamino's xStocks market`);
  return p;
}

async function main() {
  const [action, target, ...rest] = process.argv.slice(2);
  if ((action !== "freeze" && action !== "settle") || !target)
    throw new Error("usage: settler.ts freeze|settle STOCK|SERIES [--price USD] [--force]");
  const d = readDeployment();
  const entry = [...d.series]
    .reverse()
    .find((s) => s.address === target || s.stock === target.toUpperCase());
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
    const iso = (t: number | null) => (t ? new Date(t * 1000).toISOString() : "unknown");
    console.log(
      `${series.stock}: ${fmtUsd6(price)} from ${o.source}, published ${iso(o.publishedAt)}, last change ${iso(o.lastChangeAt)}`,
    );
    if (
      action === "settle" &&
      !force &&
      (o.publishedAt === null || o.publishedAt < Number(series.settleTs))
    ) {
      throw new Error(
        "the oracle has not printed a price since the open yet; rerun later or pass --force",
      );
    }
  }
  const settler = await settlerSigner();
  const pool = address(d.pool);
  const ix =
    action === "freeze"
      ? getMarkFreezeInstruction({
          settler: settler.address,
          pool,
          series: seriesAddr,
          referenceClose: price,
        })
      : getSettleSeriesInstruction({
          settler: settler.address,
          pool,
          series: seriesAddr,
          settlementPrice: price,
        });
  console.log(`${action}: ${explorer(await sendInstructions(c, settler, [ix]))}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
