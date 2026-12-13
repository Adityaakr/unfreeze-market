#!/usr/bin/env node
// Records demo mode for the Lender and Replay (live run) screens from a running app in live mode.
// Usage: node scripts/demo-lender.mjs [baseUrl]   (default http://localhost:3000)
// Writes src/data/demo/lender.json (each market's derived stress numbers and its 250 lowest-health
// loans) and src/data/demo/replay-live.json (this weekend's 5-minute shadow/oracle series and loans
// for a few assets). Only Unfreeze's computed numbers; no raw CoinGecko responses.
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const out = (f) => fileURLToPath(new URL(`../src/data/demo/${f}`, import.meta.url));

async function get(path) {
  const r = await fetch(`${base}${path}`, { headers: { cookie: "uf_mode=live" } });
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return r.json();
}

const first = await get("/api/lender?mode=live");
if (first.mode !== "live") throw new Error(`live lender not ready: ${first.notice}`);
const markets = {};
for (const m of first.markets) {
  const d = await get(`/api/lender?mode=live&market=${m.key}`);
  markets[m.key] = { data: { ...d, notice: null } };
  process.stdout.write(`${m.key} `);
}
await writeFile(out("lender.json"), JSON.stringify({ takenAt: first.computedAt, markets }));

const runs = {};
for (const a of ["NVDA", "TSLA", "SPY", "MSTR", "CRCL"]) {
  const r = await get(`/api/replay/live?mode=live&asset=${a}`);
  if (r.mode === "live") runs[a] = { ...r, notice: null };
  process.stdout.write(`${a} `);
}
await writeFile(
  out("replay-live.json"),
  JSON.stringify({ takenAt: runs.NVDA?.clock.now ?? new Date().toISOString(), runs }),
);
console.log("\nwrote lender.json and replay-live.json");
