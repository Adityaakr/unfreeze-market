// The devnet replica keeper: every minute, copy each mainnet lending oracle onto its replica feed
// (so the replica freezes and unfreezes with the real market) and liquidate any replica loan whose
// health fell below 1, like the real markets' liquidator bots. Serves its last pass as JSON on PORT.
//   REPLICA_KEEPER_SECRET=... pnpm --filter @unfreeze/replica-client devnet:keeper [--once]
import { createServer } from "node:http";

import { readOracleSnapshot } from "@unfreeze/lending";

import { readMarkets } from "../src";
import { liquidateUnhealthy, mirrorOracles, replicaClients, keeperFromEnv } from "../src/server";
import { keeperSigner } from "./env";

const INTERVAL = Number(process.env.KEEPER_INTERVAL_SEC ?? 60) * 1000;
let last: unknown = { status: "starting" };
const history: unknown[] = [];

async function pass() {
  const started = new Date().toISOString();
  const c = replicaClients();
  const keeper = process.env.REPLICA_KEEPER_SECRET ? await keeperFromEnv() : await keeperSigner();
  const readings = await readOracleSnapshot();
  const states = await readMarkets(c.rpc);
  const mirror = await mirrorOracles(c, keeper, readings, undefined, states);
  // Re-read after posting so liquidations use the prices just posted.
  const liquidations = await liquidateUnhealthy(c, keeper);
  const r = { started, finished: new Date().toISOString(), mirror, liquidations };
  if (liquidations.length || mirror.results.some((x) => x.changed)) history.unshift(r);
  history.splice(50);
  return r;
}

async function loop() {
  for (;;) {
    try {
      last = await pass();
      const l = last as Awaited<ReturnType<typeof pass>>;
      const changed = l.mirror.results
        .filter((x) => x.changed)
        .map((x) => `${x.market}/${x.symbol}`);
      console.log(
        `[keeper] ${l.finished} posted ${l.mirror.results.length} feeds${changed.length ? `, moved: ${changed.join(" ")}` : ""}; liquidations ${l.liquidations.length}`,
      );
      for (const x of l.liquidations) console.log(`[keeper]   liquidation ${JSON.stringify(x)}`);
    } catch (e) {
      last = { error: e instanceof Error ? e.message : String(e), at: new Date().toISOString() };
      console.error("[keeper] pass failed", e);
    }
    if (process.argv.includes("--once")) return;
    await new Promise((r) => setTimeout(r, INTERVAL));
  }
}

if (process.env.PORT) {
  createServer((_, res) => {
    res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" });
    res.end(
      JSON.stringify(
        { last, history },
        (_, v: unknown) => (typeof v === "bigint" ? v.toString() : v),
        2,
      ),
    );
  }).listen(Number(process.env.PORT));
}

loop().then(() => process.exit(0));
