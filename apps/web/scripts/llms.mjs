#!/usr/bin/env node
// Writes the agent-facing text files from the repo's own docs (https://llmstxt.org):
//   llms.txt                      (repo root) and apps/web/public/llms.txt: summary and links
//   apps/web/public/llms-full.txt README, AGENTS.md and every docs/*.md, concatenated
// Usage: node apps/web/scripts/llms.mjs   (run after any docs change; no network, no keys)
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const SITE = "https://unfreeze-market.vercel.app";
const REPO = "https://github.com/Adityaakr/unfreeze-market";
const RECORDER = "https://recorder-production-0e34e716.up.railway.app";
const PROGRAM = "8drrAqAg5nXsNYAXkKJVdbE9ac82wNQsaQz5rZuvXXYc";

const read = (rel) => readFileSync(join(ROOT, rel), "utf8");
const docs = readdirSync(join(ROOT, "docs"))
  .filter((f) => f.endsWith(".md"))
  .sort();

/** First prose paragraph of a doc, one line, as its link description. */
function blurb(rel) {
  const lines = read(rel).split("\n");
  const out = [];
  for (const l of lines.slice(1)) {
    const t = l.trim();
    if (!t) {
      if (out.length) break;
      continue;
    }
    if (/^(#|\||```|<|!\[|- |\d+\. )/.test(t)) {
      if (out.length) break;
      continue;
    }
    out.push(t);
  }
  const s = out
    .join(" ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/`/g, "");
  const first = s.match(/^.*?[.:](\s|$)/)?.[0]?.trim() ?? s;
  return first.length > 220 ? `${first.slice(0, 217)}...` : first;
}

/** One line per doc; a new doc without an entry falls back to its first sentence. */
const ABOUT = {
  "market.md":
    "market size on every chain, TAM, SAM and SOM, planned prices, unit economics, comparables and what is not proved",
  "alerts.md":
    "alert rules, the evaluator, Telegram and webhooks, and the Solana Action (Blink) for fixes",
  "api.md": "every public JSON route of the web app and the recorder, with a worked example",
  "devnet.md":
    "where Portfolio and Cover transactions settle (Solana devnet): lending program, live-priced oracle, keeper, relay, test funds",
  "architecture.md":
    "system, data flow, weekend timeline, fix sequence and cover state machine (Mermaid); where each formula lives; trust model",
  "cover.md":
    "weekend gap cover: contract terms, the Anchor program on devnet, client, keeper, review",
  "coingecko.md":
    "how the web app calls CoinGecko: endpoint catalog, cache, budget, live stream, asset and markets screens",
  "data-checks.md":
    "field-level checks of every CoinGecko endpoint used, run during a weekend freeze",
  "decisions.md": "one dated line per design decision and why",
  "deploy.md": "Vercel and Railway deployments, environment, smoke test",
  "design-system.md": "how to build a screen: tokens, components, provenance drawer, attribution",
  "desk.md": "Desk, asset and Position screens and their route handlers",
  "qa-design.md":
    "design QA of the homepage and app screens against the Framer template: method, fixes, open items",
  "qa-e2e.md":
    "end-to-end QA checklist with evidence: suites, smoke, numbers against CoinGecko and the protocols, fix, cover, secrets",
  "engine.md":
    "formulas: units, shadow price, calendar, health, probability, cost, fix sizing, lender measures, cover pricing",
  "fix-cover.md": "Fix and Cover screens: sizing, build, simulation, signing, quotes",
  "lending.md":
    "Kamino and Jupiter Lend readers, oracle states, fix builders, reconciliation against each protocol",
  "recorder.md": "the minute recorder: what it stores, units, schema, read API, call budget",
  "references.md": "every outside source on the weekend-gap problem, with URLs and verbatim quotes",
  "research.md":
    "replays of November 2026, calibration over 75 weekends, ten years of weekend gaps",
};
const docLinks = docs.map(
  (f) => `- [docs/${f}](${REPO}/blob/main/docs/${f}): ${ABOUT[f] ?? blurb(`docs/${f}`)}`,
);

const llms = `# Unfreeze

> The 24/7 price layer for tokenized stocks. Tokenized stocks trade around the clock, but lending
> markets price them at Friday's close all weekend. Unfreeze delivers a live weekend price with a
> confidence grade, and scores it in public at every reopen. On Solana it covers Kamino and Jupiter
> Lend loans backed by tokenized stocks (xStocks): it builds a live shadow price from CoinGecko API
> data (perps, exchange tickers, onchain pools), projects each loan to the unfreeze (T1 Sunday 20:00
> ET, T2 Monday 09:30 ET; Kamino stays frozen to T2), builds a one-signature fix as an unsigned,
> simulated mainnet transaction, sends alerts with a Solana Action (Blink) link, and prices weekend
> gap cover. Market data is live mainnet; actions in Portfolio and Cover (open a loan, fix it, buy
> and claim cover) settle on Solana devnet with test tokens. It measures risk; it is not financial
> advice.

Every number Unfreeze shows carries its provenance (formula, inputs, sources, time) in the UI drawer
and in the API's \`prov\` fields. Missing values are \`null\`, never 0. Money is decimal.js. The
CoinGecko key is server-only; no route returns it. Nothing in the project signs a mainnet
transaction. Built for Long Tail (CoinGecko API x Superteam, Trading & Financial Markets track).

## Start here

- [README](${REPO}/blob/main/README.md): the problem with cited sources, what Unfreeze does, how CoinGecko API and Solana are used, evidence, quick start
- [AGENTS.md](${REPO}/blob/main/AGENTS.md): layout, commands, invariants, how to verify any number end to end
- [llms-full.txt](${SITE}/llms-full.txt): README, AGENTS.md and every doc in one file

## Live

- [App](${SITE}): Markets ${SITE}/app/desk, Lender risk ${SITE}/app/lender, Portfolio ${SITE}/app/portfolio, Cover ${SITE}/app/cover, Called shot ${SITE}/app/called-shot, Replay ${SITE}/app/replay, Alerts ${SITE}/app/alerts, Data sources ${SITE}/app/coingecko; any wallet's real loans at ${SITE}/app/position?wallet= and their fix at ${SITE}/app/fix?wallet=, an asset at ${SITE}/app/asset/NVDAx; add ?mode=demo for the recorded mid-freeze snapshot of Sat 12 Dec 2026
- [API index](${SITE}/api): every JSON route, no key needed
- [OpenAPI 3.1](${SITE}/openapi.json): schemas for DeskData, DeskRow, AssetDetail, PositionData, CoverView, Provenance
- [Recorder](${RECORDER}): minute-by-minute raw inputs since Sat 12 Dec 2026 21:06 UTC; ${RECORDER}/health, ${RECORDER}/status, ${RECORDER}/api/latest, ${RECORDER}/api/quotes?asset=NVDA
- [Gap-cover program on devnet](https://explorer.solana.com/address/${PROGRAM}?cluster=devnet): ${PROGRAM}
- [Solana Action](${SITE}/actions.json): /api/actions/fix?wallet=&loan= returns a Blink card for a loan's fix
- [CoinGecko usage](${SITE}/api/cg/usage): every CoinGecko endpoint used, what it powers, live call counts

## Try it

- Shadow price and its sources: ${SITE}/api/desk/NVDA?mode=demo (read .row.prov.shadow and .sources)
- A real Kamino loan projected to the unfreeze: ${SITE}/api/position?wallet=UnsfpGYSj9aBBtvE4Bvn7XHMmv8C258rJr28pKuuSYR&mode=demo
- Weekend gap cover price: ${SITE}/api/cover?stock=NVDA
- This weekend's called shot, proved and scored: ${REPO}/blob/main/research/out/evidence-2026-12-14.json lists every claim with its value, source and a check command; live score at ${RECORDER}/api/forecast/reconcile?cutoff=2026-12-14T00:15:00Z; Bitcoin timestamp proof at ${REPO}/blob/main/research/out/forecast-2026-12-14.json.ots

## Docs

${docLinks.join("\n")}

## Optional

- [Diagrams](${REPO}/blob/main/docs/diagrams/README.md): Excalidraw sources and SVG renderer
- [Research](${REPO}/blob/main/research/README.md): replays, calibration and ten years of weekend gaps; derived datasets in research/out
`;

/** README images become their alt text; everything else is kept as written. */
function plain(md) {
  return md
    .replace(
      /<p align="center">\s*(?:<a [^>]*>)?<img [^>]*alt="([^"]*)"[^>]*>(?:<\/a>)?\s*<\/p>/g,
      "[Image: $1]",
    )
    .replace(/<img [^>]*alt="([^"]*)"[^>]*>/g, "$1")
    .replace(/<\/?(p|a|b|br|sub|details|summary)( [^>]*)?\/?>/g, "");
}

const parts = [
  ["README.md", read("README.md")],
  ["AGENTS.md", read("AGENTS.md")],
  ...docs.map((f) => [`docs/${f}`, read(`docs/${f}`)]),
];
const full = [
  `# Unfreeze: full documentation\n\nGenerated by apps/web/scripts/llms.mjs from ${REPO} (README, AGENTS.md, docs/*.md). Summary: ${SITE}/llms.txt\n`,
  ...parts.map(([name, body]) => `\n\n---\n\n<!-- file: ${name} -->\n\n${plain(body).trim()}\n`),
].join("");

writeFileSync(join(ROOT, "llms.txt"), llms);
writeFileSync(join(ROOT, "apps/web/public/llms.txt"), llms);
writeFileSync(join(ROOT, "apps/web/public/llms-full.txt"), full);
console.log(`llms.txt ${llms.length} B, llms-full.txt ${full.length} B from ${parts.length} files`);
