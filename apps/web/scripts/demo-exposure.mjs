#!/usr/bin/env node
/**
 * Writes src/data/demo/exposure.json: loans per collateral stock and how many slip at the shadow
 * price, from the recorder's live loan snapshot restated at the demo snapshot's gaps. Derived
 * numbers only. Run: pnpm demo:exposure
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const { computeExposure } = await import(join(here, "../src/lib/desk/exposure-core.ts"));
const url = (
  process.env.RECORDER_API_URL ?? "https://recorder-production-0e34e716.up.railway.app"
).replace(/\/$/, "");
const snap = JSON.parse(readFileSync(join(here, "../src/data/demo/snapshot.json"), "utf8"));
const gaps = Object.fromEntries(snap.desk.rows.map((r) => [r.asset, r.gap]));
const res = await fetch(`${url}/api/loans`);
if (!res.ok) throw new Error(`recorder /api/loans: ${res.status}`);
const { rows } = await res.json();
const out = computeExposure(rows, gaps);
writeFileSync(join(here, "../src/data/demo/exposure.json"), `${JSON.stringify(out, null, 2)}\n`);
console.log(
  `loans ${out.loans}, debt ${Math.round(out.debtUsd)}, assets ${Object.keys(out.assets).length}, as of ${out.asOf}`,
);
