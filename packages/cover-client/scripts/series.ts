// Open one series per stock for the freeze window in progress (or the next one),
// and optionally the following ones, with times from the engine's market calendar.
//   pnpm --filter @unfreeze/cover-client devnet:series NVDA TSLA [--weeks 3]
import { address } from "@solana/kit";
import { freezeWindowsBetween } from "@unfreeze/engine";

import { fetchSeries, findSeriesPda, getOpenSeriesInstruction, seriesWindow } from "../src";
import { sendInstructions } from "../src/server";
import { adminSigner, clients, explorer, readDeployment, writeDeployment } from "./env";

async function main() {
  const argv = process.argv.slice(2);
  const wi = argv.indexOf("--weeks");
  const weeks = wi >= 0 ? Number(argv.splice(wi, 2)[1]) : 1;
  const stocks = argv.map((s) => s.toUpperCase());
  if (!stocks.length || !(weeks >= 1))
    throw new Error("usage: series.ts STOCK [STOCK...] [--weeks N]");
  const c = clients();
  const admin = await adminSigner();
  const d = readDeployment();
  const pool = address(d.pool);
  const now = Math.floor(Date.now() / 1000);
  const first = seriesWindow(now);
  const windows = [first];
  if (weeks > 1) {
    for (const w of freezeWindowsBetween(
      first.settleTs,
      first.settleTs + (weeks - 1) * 7 * 86_400,
    )) {
      if (w.freezeStart > first.freezeTs && windows.length < weeks)
        windows.push({ freezeTs: w.freezeStart, t1Ts: w.t1, settleTs: w.t2 });
    }
  }
  for (const w of windows) await openWindow(w);
  writeDeployment(d);

  async function openWindow(w: { freezeTs: number; t1Ts: number; settleTs: number }) {
    console.log(
      `window: freeze ${new Date(w.freezeTs * 1000).toISOString()}  T1 ${new Date(w.t1Ts * 1000).toISOString()}  settle (T2) ${new Date(w.settleTs * 1000).toISOString()}`,
    );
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
        console.log(
          `${stock}: open_series ${existing} ${explorer(await sendInstructions(c, admin, [instruction]))}`,
        );
      } else {
        console.log(`${stock}: series ${existing} already open`);
      }
      if (!d.series.some((s) => s.address === existing)) {
        d.series.push({ stock, address: existing, freezeTs: w.freezeTs, settleTs: w.settleTs });
      }
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
