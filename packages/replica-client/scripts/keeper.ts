// The devnet replica keeper. Every minute: read the real markets' oracles (they decide when the
// replica is frozen) and CoinGecko's live price of each real xStock (what the replica posts while
// the market publishes), post every replica feed, then liquidate replica loans that have been below
// health 1 for LIQUIDATION_GRACE_SEC (users get the first chance). Serves its last pass and health
// as JSON on PORT: HTTP 503 when the keeper's SOL is low or the last pass failed.
//   REPLICA_KEEPER_SECRET=... pnpm --filter @unfreeze/replica-client devnet:keeper [--once]
import { createServer } from "node:http";

import { readOracleSnapshot } from "@unfreeze/lending";

import { readMarkets } from "../src";
import {
  coingeckoPrices,
  keeperFromEnv,
  liquidateUnhealthy,
  mirrorOracles,
  replicaClients,
  type LivePrices,
} from "../src/server";
import { keeperSigner } from "./env";

const INTERVAL = Number(process.env.KEEPER_INTERVAL_SEC ?? 60) * 1000;
const GRACE = Number(process.env.LIQUIDATION_GRACE_SEC ?? 900);
const LOW_SOL = Number(process.env.KEEPER_LOW_SOL ?? 0.2);
const unhealthySince = new Map<string, number>();
let health = { ok: false, keeperSol: null as number | null, lastOk: null as string | null };
let last: unknown = { status: "starting" };
const history: unknown[] = [];

async function pass() {
  const started = new Date().toISOString();
  const c = replicaClients();
  const keeper = process.env.REPLICA_KEEPER_SECRET ? await keeperFromEnv() : await keeperSigner();
  const readings = await readOracleSnapshot();
  let live: LivePrices = new Map();
  let coingecko: string = "ok";
  try {
    live = await coingeckoPrices();
  } catch (e) {
    coingecko = `failed: ${e instanceof Error ? e.message.slice(0, 160) : String(e)}`;
  }
  const states = await readMarkets(c.rpc);
  const mirror = await mirrorOracles(c, keeper, readings, undefined, states, live);
  // Re-read after posting so liquidations use the prices just posted.
  const liquidations = await liquidateUnhealthy(c, keeper, undefined, undefined, {
    graceSecs: GRACE,
    seen: unhealthySince,
  });
  const sol = Number((await c.rpc.getBalance(keeper.address).send()).value) / 1e9;
  const finished = new Date().toISOString();
  health = { ok: sol >= LOW_SOL, keeperSol: sol, lastOk: finished };
  const r = { started, finished, coingecko, keeperSol: sol, mirror, liquidations };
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
      health = { ...health, ok: false };
      console.error("[keeper] pass failed", e);
    }
    if (process.argv.includes("--once")) return;
    await new Promise((r) => setTimeout(r, INTERVAL));
  }
}

if (process.env.PORT) {
  createServer((_, res) => {
    res.writeHead(health.ok ? 200 : 503, {
      "content-type": "application/json",
      "access-control-allow-origin": "*",
    });
    res.end(
      JSON.stringify(
        { health, last, history },
        (_, v: unknown) => (typeof v === "bigint" ? v.toString() : v),
        2,
      ),
    );
  }).listen(Number(process.env.PORT));
}

loop().then(() => process.exit(0));
