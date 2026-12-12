// Settlement keeper: every minute, mark freezes and settle series with the
// lending oracle's mainnet price (stated trust: settler key on devnet).
//   pnpm --filter @unfreeze/cover-client devnet:keeper          # loop
//   pnpm --filter @unfreeze/cover-client devnet:keeper --once
// Env: COVER_SETTLER_SECRET (or COVER_SETTLER_KEYPAIR), COVER_RPC_URL, SOLANA_RPC_URL (mainnet reads),
// KEEPER_INTERVAL_SEC (60), PORT (serves /health when set).
import { address } from "@solana/kit";
import { createServer } from "node:http";

import { DEVNET_DEPLOYMENT } from "../src";
import { runKeeperOnce, type KeeperResult } from "../src/keeper";
import { readKaminoPrices } from "../src/oracle";
import { clients, explorer, fmtUsd6, settlerSigner } from "./env";

const once = process.argv.includes("--once");
const interval = Number(process.env.KEEPER_INTERVAL_SEC ?? 60) * 1000;
let last: { at: string; results: KeeperResult[]; error?: string } = { at: "never", results: [] };

function log(r: KeeperResult) {
  const a = r.action;
  const what =
    a.kind === "wait"
      ? `wait (${a.reason})`
      : a.kind === "claim"
        ? `claim ${fmtUsd6(a.amount)} USDC for policy ${a.policy}`
        : a.kind === "expire"
          ? `expire policy ${a.policy}`
          : `${a.kind} at ${fmtUsd6(a.price)} from ${a.source}`;
  const how = r.signature ? explorer(r.signature) : (r.error ?? "");
  console.log(`${new Date().toISOString()} ${a.stock} ${a.series}: ${what} ${how}`);
}

async function tick() {
  if (!DEVNET_DEPLOYMENT) throw new Error("no devnet deployment");
  try {
    const results = await runKeeperOnce({
      clients: clients(),
      settler: await settlerSigner(),
      pool: address(DEVNET_DEPLOYMENT.pool),
      readPrices: readKaminoPrices,
    });
    results.forEach(log);
    last = { at: new Date().toISOString(), results };
  } catch (e) {
    last = { at: new Date().toISOString(), results: [], error: String((e as Error)?.message ?? e) };
    console.error(`${last.at} keeper pass failed: ${last.error}`);
  }
}

async function main() {
  await tick();
  if (once) return;
  if (process.env.PORT) {
    createServer((req, res) => {
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify({ ok: true, pool: DEVNET_DEPLOYMENT?.pool, last }, (_, v: unknown) =>
          typeof v === "bigint" ? v.toString() : v,
        ),
      );
    }).listen(Number(process.env.PORT));
  }
  setInterval(() => void tick(), interval);
}

void main();
