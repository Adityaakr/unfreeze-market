#!/usr/bin/env node
// Smoke check: every static page and GET API route under apps/web/src/app returns 200
// and renders. Usage: node scripts/smoke.mjs [baseUrl]  (default https://unfreeze-market.vercel.app)
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const base = (
  process.argv[2] ??
  process.env.SMOKE_BASE ??
  "https://unfreeze-market.vercel.app"
).replace(/\/$/, "");
const appDir = fileURLToPath(new URL("../apps/web/src/app", import.meta.url));

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/^(page|route)\.(t|j)sx?$/.test(name)) out.push(p);
  }
  return out;
}

const targets = [];
for (const file of walk(appDir)) {
  const segs = relative(appDir, file).split(sep).slice(0, -1);
  if (segs.some((s) => s.startsWith("[") || s.startsWith("_") || s.startsWith("@"))) continue;
  const path = "/" + segs.filter((s) => !(s.startsWith("(") && s.endsWith(")"))).join("/");
  const isRoute = /route\.(t|j)sx?$/.test(file);
  if (isRoute && !/export\s+(async\s+)?(function|const)\s+GET\b/.test(readFileSync(file, "utf8")))
    continue;
  targets.push({ path, kind: isRoute ? "api" : "page" });
}
targets.sort((a, b) => a.path.localeCompare(b.path));

// GET routes that answer 400 without a parameter: call them with a sample value instead.
const SAMPLE_QUERY = {
  "/api/devnet/balances": "wallet=54JMujhRfdfFq7ixFu6S4LTcThihaxoz6yPzWF8MgJ4Y",
  "/api/fix/confirm": `sig=${"1".repeat(64)}`,
  "/api/lender/open": "owner=E3NiM5n6s5CKKWrrhaeVjVSTKscRrysCtZeXnxn6yMgp",
};
for (const t of targets) if (SAMPLE_QUERY[t.path]) t.path += `?${SAMPLE_QUERY[t.path]}`;

// No-wallet paths: demo mode, a pasted address (first demo wallet) and one asset page.
const has = (p) => targets.some((t) => t.path === p);
if (has("/app/desk"))
  targets.push(
    { path: "/app/desk?mode=demo", kind: "page" },
    { path: "/app/desk/NVDA", kind: "page" },
  );
if (has("/api/desk"))
  targets.push(
    { path: "/api/desk?mode=demo", kind: "api" },
    { path: "/api/desk/NVDA", kind: "api" },
  );
if (has("/api/position")) {
  const wallet = await fetch(`${base}/api/position`, { signal: AbortSignal.timeout(30_000) })
    .then((r) => r.json())
    .then((d) => d?.demoWallets?.[0]?.owner)
    .catch(() => undefined);
  if (wallet) {
    for (const mode of ["demo", "live"]) {
      targets.push({ path: `/api/position?wallet=${wallet}&mode=${mode}`, kind: "api" });
      targets.push({ path: `/app/position?wallet=${wallet}&mode=${mode}`, kind: "page" });
    }
  } else
    targets.push({ path: "/api/position#no-demo-wallets", kind: "api", fail: "no demoWallets" });
}

let failed = 0;
for (const t of targets) {
  const started = Date.now();
  let status = 0;
  let note = "";
  try {
    // live position reads go to mainnet RPC and can take ~10s; the route allows 60s
    const res = await fetch(base + t.path, { signal: AbortSignal.timeout(60_000) });
    status = res.status;
    const body = await res.text();
    if (t.kind === "page") {
      if (!/<title>[^<]+<\/title>/.test(body)) note = "no <title>";
      if (/Application error|Internal Server Error/.test(body)) note = "error page";
    }
    // Same-site redirects (/app -> /app/desk) are fine; an off-site one is a login wall.
    if (new URL(res.url).origin !== new URL(base).origin)
      note = `redirected off-site to ${res.url}`;
    else if (t.kind === "api" && (res.headers.get("content-type") ?? "").includes("json")) {
      try {
        JSON.parse(body);
      } catch {
        note = "bad json";
      }
    }
  } catch (e) {
    note = String(e?.message ?? e);
  }
  if (t.fail) note = t.fail;
  const ok = status === 200 && !note;
  if (!ok) failed++;
  console.log(
    `${ok ? "ok  " : "FAIL"} ${String(status).padEnd(3)} ${t.kind.padEnd(4)} ${t.path} ${Date.now() - started}ms ${note}`,
  );
}
console.log(`${targets.length - failed}/${targets.length} ok against ${base}`);
process.exit(failed ? 1 : 0);
