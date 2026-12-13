// Derive the Cover screen's gap data from research/out/gaps.json: per stock, the weekend and
// long-weekend log gaps (Friday close to Monday open, dividend-adjusted) and the three largest drops.
// Run from the repo root: node apps/web/scripts/cover-gaps.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const src = JSON.parse(readFileSync(`${root}research/out/gaps.json`, "utf8"));
const out = { meta: { from: "research/out/gaps.json", generatedAt: src.meta.generatedAt, source: src.meta.source.name }, stocks: {} };
for (const [k, s] of Object.entries(src.stocks)) {
  const cols = s.gapColumns;
  const iClose = cols.indexOf("close"), iOpen = cols.indexOf("open"), iKind = cols.indexOf("kind"), iGap = cols.indexOf("logGap");
  const gaps = s.gaps.filter((g) => g[iKind] === "W" || g[iKind] === "L").map((g) => [g[iClose], g[iOpen], g[iGap]]);
  out.stocks[k] = {
    n: gaps.length,
    sigma: s.sigma,
    sigmaLast2y: s.sigmaLast2y,
    firstClose: s.firstClose,
    lastOpen: s.lastOpen,
    lowSample: s.lowSample,
    largestDrops: s.largestDrops.slice(0, 3).map((d) => ({ close: d.close, open: d.open, pct: d.pct })),
    gaps,
  };
}
writeFileSync(`${root}apps/web/src/data/cover-gaps.json`, JSON.stringify(out));
console.log(Object.fromEntries(Object.entries(out.stocks).map(([k, v]) => [k, v.n])));
