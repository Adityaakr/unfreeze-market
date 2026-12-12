#!/usr/bin/env node
// Records demo mode: derived Desk, asset and Position read models from a running app in live mode.
// Usage: node scripts/demo-snapshot.mjs [baseUrl]   (default http://localhost:3000)
// Only Unfreeze's computed numbers are written (shadow prices, bands, weights, health, odds), with
// the venue names and per-share prices behind each shadow price; no raw CoinGecko responses.
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const out = fileURLToPath(new URL("../src/data/demo/snapshot.json", import.meta.url));

async function get(path) {
  const r = await fetch(`${base}${path}`, { headers: { cookie: "uf_mode=live" } });
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return r.json();
}

const desk = await get("/api/desk?mode=live");
if (desk.mode !== "live" || desk.notice?.includes("unavailable")) throw new Error("live desk unavailable");
const assets = {};
for (const row of desk.rows) {
  const a = await get(`/api/desk/${row.asset}?mode=live`);
  a.sources = a.sources.slice(0, 40);
  const stride = Math.max(1, Math.ceil(a.series.length / 180));
  a.series = a.series.filter((_, i) => i % stride === 0 || i === a.series.length - 1);
  assets[row.asset] = a;
  process.stdout.write(`${row.asset} `);
}
const { wallets } = await get("/api/position");
const positions = {};
for (const w of wallets) {
  try {
    const p = await get(`/api/position?wallet=${w.owner}&mode=live`);
    if (p.loans?.length) positions[w.owner] = p;
    process.stdout.write(`\n${w.owner} ${p.loans?.length ?? 0} loans`);
  } catch (e) {
    process.stdout.write(`\n${w.owner} failed: ${e.message}`);
  }
}
const snapshot = { takenAt: desk.clock.now, desk: { ...desk, notice: null }, assets, positions };
await writeFile(out, JSON.stringify(snapshot));
console.log(`\nwrote ${out}`);
