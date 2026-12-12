// Snapshot the recorder's latest loans, oracle and shadow read models into research/.cache/live/
// (gitignored), so the live weekend report can show each loan just before and after T1 and T2.
// The recorder API serves only the latest loan snapshot, hence this sampler.
// Run once: node research/scripts/snapshot-live.ts     Loop: see docs/research.md
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { CACHE_DIR, ensureDir } from "../lib/common.ts";

export const RECORDER = process.env.RECORDER_URL ?? "https://recorder-production-0e34e716.up.railway.app";
export const LIVE_MARKETS = [
  "5wJeMrUYECGq41fxRESKALVcHnNX26TAWy4W98yULsua", // Kamino xStocks
  "8BNUWRSibVasaAmhYpBCFpGgMisGKfVAf9ho3Cmf6vjr", // Kamino Sentora xStocks
  "CF32kn7AY8X1bW7ZkGcHc4X9ZWTxqKGCJk6QwrQkDcdw", // Kamino Opening Bell
  "jupiter-lend",
];

async function get(path: string): Promise<unknown> {
  const res = await fetch(`${RECORDER}${path}`, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${path}`);
  return res.json();
}

async function main() {
  const dir = join(CACHE_DIR, "live");
  ensureDir(dir);
  const at = new Date().toISOString();
  const snap: Record<string, unknown> = { at, latest: await get("/api/latest"), loans: {} };
  for (const m of LIVE_MARKETS) {
    try {
      (snap.loans as Record<string, unknown>)[m] = await get(`/api/loans?market=${m}`);
    } catch (err) {
      (snap.loans as Record<string, unknown>)[m] = { error: (err as Error).message };
    }
  }
  const file = join(dir, `snap-${at.replace(/[:.]/g, "")}.json`);
  writeFileSync(file, JSON.stringify(snap));
  console.log(`snapshot ${at}`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
