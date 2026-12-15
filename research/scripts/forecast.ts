// The called shot (docs/called-shot.md): fetch the forecast the recorder froze at the cut-off,
// check its hash and write it to research/out.
//   node research/scripts/forecast.ts preview            what the file would hold now (public part)
//   node research/scripts/forecast.ts verify [cutoff]    before the reveal: forecast-<date>.public.json
//                                                       after: forecast-<date>.json, byte-identical
//                                                       to the hashed file (sha256 checked)
//   node research/scripts/forecast.ts reconcile [cutoff] called-shot-<date>.json (first prints, errors)
//   A cut-off of "kamino" means the latest Kamino call (T2); its files end in -kamino.json.
// No key needed: everything comes from the recorder's read API.
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { ensureDir, OUT_DIR, scriptPath } from "../lib/common.ts";

const RECORDER = process.env.RECORDER_URL ?? "https://recorder-production-0e34e716.up.railway.app";
const SCRIPT = scriptPath(import.meta.url);
const [cmd = "verify", cutoffArg] = process.argv.slice(2);

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

async function get(path: string): Promise<Response> {
  const res = await fetch(`${RECORDER}${path}`, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok && res.status !== 403) throw new Error(`HTTP ${res.status} ${path}`);
  return res;
}

interface View {
  checkpoint?: "T1" | "T2";
  cutoff: string;
  t1: string;
  sha256: string;
  revealed: boolean;
  revealAt: string;
  file: { cutoff: string; window: { t1: string }; stocks: unknown[] };
}

// The date of the reopen (T1) in UTC names the file: forecast-2026-12-14.json.
const dateOf = (iso: string) => iso.slice(0, 10);
const q =
  cutoffArg === "kamino"
    ? "?checkpoint=T2"
    : cutoffArg
      ? `?cutoff=${encodeURIComponent(cutoffArg)}`
      : "";

async function main() {
  ensureDir(OUT_DIR);
  if (cmd === "preview") {
    const p = (await (await get("/api/forecast/preview")).json()) as {
      sha256: string;
      file: View["file"];
    };
    console.log(`preview at ${p.file.cutoff}: sha256 ${p.sha256}, ${p.file.stocks.length} stocks`);
    return;
  }
  const res = await fetch(`${RECORDER}/api/forecast${q}`, { signal: AbortSignal.timeout(60_000) });
  if (res.status === 404) {
    console.log(
      "no forecast stored yet: the recorder freezes it at the cut-off (docs/called-shot.md)",
    );
    return;
  }
  if (!res.ok) throw new Error(`HTTP ${res.status} /api/forecast`);
  const v = (await res.json()) as View;
  if (cutoffArg === "kamino" && v.checkpoint !== "T2") {
    console.log("no Kamino call stored yet: it locks at 09:00 ET on the reopening day");
    return;
  }
  const date = `${dateOf(v.t1)}${v.checkpoint === "T2" ? "-kamino" : ""}`;
  if (cmd === "verify") {
    if (!v.revealed) {
      const out = join(OUT_DIR, `forecast-${date}.public.json`);
      writeFileSync(
        out,
        `${JSON.stringify({ meta: { script: SCRIPT, recorder: RECORDER, note: "Public part before the reveal; the hash covers the full file including the per-loan table.", revealAt: v.revealAt }, cutoff: v.cutoff, sha256: v.sha256, file: v.file }, null, 2)}\n`,
      );
      console.log(`sealed until ${v.revealAt}; wrote ${out} (sha256 ${v.sha256})`);
      return;
    }
    const raw = await (
      await get(`/api/forecast/raw?cutoff=${encodeURIComponent(v.cutoff)}`)
    ).text();
    const h = sha256(raw);
    if (h !== v.sha256) throw new Error(`hash mismatch: stored ${v.sha256}, body ${h}`);
    const out = join(OUT_DIR, `forecast-${date}.json`);
    writeFileSync(out, raw); // exact bytes: shasum -a 256 of this file equals the published hash
    console.log(`verified sha256 ${h}; wrote ${out}`);
    return;
  }
  if (cmd === "reconcile") {
    const r = (await (await get(`/api/forecast/reconcile${q}`)).json()) as Record<string, unknown>;
    const out = join(OUT_DIR, `called-shot-${date}.json`);
    writeFileSync(
      out,
      `${JSON.stringify({ meta: { script: SCRIPT, recorder: RECORDER, generatedAt: new Date().toISOString() }, ...r }, null, 2)}\n`,
    );
    console.log(`wrote ${out}`);
    return;
  }
  throw new Error(`unknown command ${cmd}`);
}

await main();
