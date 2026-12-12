// Open one series per stock for the freeze window in progress (or the next one),
// with times from the engine's market calendar.
//   pnpm --filter @unfreeze/cover-client devnet:series NVDA TSLA
import { address } from "@solana/kit";

import { fetchSeries, findSeriesPda, getOpenSeriesInstruction, seriesWindow } from "../src";
import { sendInstructions } from "../src/server";
import { adminSigner, clients, explorer, readDeployment, writeDeployment } from "./env";

async function main() {
  const stocks = process.argv.slice(2).map((s) => s.toUpperCase());
  if (!stocks.length) throw new Error("usage: series.ts STOCK [STOCK...]");
  const c = clients();
  const admin = await adminSigner();
  const d = readDeployment();
  const pool = address(d.pool);
  const w = seriesWindow(Math.floor(Date.now() / 1000));
  console.log(`window: freeze ${new Date(w.freezeTs * 1000).toISOString()}  T1 ${new Date(w.t1Ts * 1000).toISOString()}  settle (T2) ${new Date(w.settleTs * 1000).toISOString()}`);
  for (const stock of stocks) {
    const existing = await findSeriesPda(pool, stock, BigInt(w.freezeTs));
    if (!(await fetchSeries(c.rpc, existing))) {
      const { instruction } = await getOpenSeriesInstruction({
        admin: admin.address,
        pool,
        stock,
        freezeTs: BigInt(w.freezeTs),
        settleTs: BigInt(w.settleTs),
      });
      console.log(`${stock}: open_series ${existing} ${explorer(await sendInstructions(c, admin, [instruction]))}`);
    } else {
      console.log(`${stock}: series ${existing} already open`);
    }
    if (!d.series.some((s) => s.address === existing)) {
      d.series.push({ stock, address: existing, freezeTs: w.freezeTs, settleTs: w.settleTs });
    }
  }
  writeDeployment(d);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
