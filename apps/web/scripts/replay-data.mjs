#!/usr/bin/env node
// Builds the Replay screen's data from research/out (derived numbers only, no raw API responses).
// Usage: node apps/web/scripts/replay-data.mjs
// Reads research/out/replays.json and research/out/replay-<id>.json (research/scripts/replay.ts)
// and writes apps/web/src/data/replay/<id>.json: the 5-minute oracle/shadow timeline, the freeze per
// Kamino market, session lows, the loans with hourly health at both prices, liquidations and
// freeze-time draws, each draw checked against the shadow price at that hour.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const outDir = fileURLToPath(new URL("../src/data/replay/", import.meta.url));
const read = async (p) => JSON.parse(await readFile(root + p, "utf8"));

const r6 = (v) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : null);
const r2 = (v) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 100) / 100 : null);

/** Loans listed per event: the nearest at the shadow price, then the largest by debt. */
const LOANS_SHOWN = 14;

const index = await read("research/out/replays.json");
await mkdir(outDir, { recursive: true });
const list = [];
for (const ev of index.events) {
  const j = await read(ev.file);
  const L = j.loans;
  const xs = j.oracle.freezeByMarket;
  const markets = Object.entries(xs).map(([key, m]) => ({
    key,
    market: m.market,
    frozenPrice: r6(m.frozenPrice),
    firstHourAtPrice: m.firstHourAtPrice,
    lastHourAtPrice: m.lastHourAtPrice,
    hoursHeld: m.hoursHeld,
    unfreezeHour: m.unfreezeHour,
    unfreezePrice: r6(m.unfreezePrice),
    stepPct: r6(m.stepPct),
    liquidationThreshold: m.liquidationThreshold ?? null,
    nvdaxBorrowedDuringFreeze: m.nvdaxBorrowedDuringFreeze ?? null,
    nvdaxDepositsUsdAtFreeze: r2(m.nvdaxDepositsUsdAtFreeze),
  }));

  // Hourly oracle per market: [t, price].
  const oc = j.oracleHourlyColumns;
  const ti = oc.indexOf("t");
  const pi = oc.indexOf("price");
  const oracleHourly = Object.fromEntries(
    Object.entries(j.oracleHourly).map(([k, rows]) => [k, rows.map((r) => [r[ti], r6(r[pi])])]),
  );

  // Loans: hourly health at the oracle and at the shadow price.
  const obls = L.obligations.filter((o) => Array.isArray(o.hourly) && o.hourly.length > 0);
  const nearest = [...obls].sort(
    (a, b) => (a.minHealthAtShadowDuringFreeze ?? 9) - (b.minHealthAtShadowDuringFreeze ?? 9),
  );
  const byDebt = [...obls].sort((a, b) => b.debtUsd - a.debtUsd);
  const picked = [];
  for (const o of [...nearest.slice(0, 8), ...byDebt]) {
    if (picked.length >= LOANS_SHOWN) break;
    if (!picked.includes(o)) picked.push(o);
  }
  const loans = picked.map((o) => {
    const c = o.hourlyColumns;
    const at = (n) => c.indexOf(n);
    return {
      obligation: o.obligation,
      owner: o.owner ?? null,
      market: o.market,
      debtUsd: r2(o.debtUsd),
      healthAtT1: o.healthAtT1 ?? null,
      healthBeforeOpen: o.healthBeforeOpen ?? null,
      healthAfterOpen: o.healthAfterOpen ?? null,
      minHealthAtShadowDuringFreeze: r6(o.minHealthAtShadowDuringFreeze),
      hourly: o.hourly.map((h) => [
        h[at("t")],
        r6(h[at("healthAtOracle")]),
        r6(h[at("healthAtShadow")]),
        r2(h[at("debtUsd")]),
      ]),
    };
  });

  // Freeze-time draws, each placed against the loan's health at shadow in that hour. A draw passes
  // at the frozen price; it is flagged when the loan's LTV at the shadow price sits above max LTV
  // (health at shadow < liquidation LTV / max LTV), i.e. the shadow price would have refused it.
  const kl = await read("research/out/kamino-nvdax-loans.json");
  const maxLtvByMarket = Object.fromEntries(
    kl.markets.map((m) => [m.name, { maxLtv: m.maxLtv, liqLtv: m.liquidationLtv }]),
  );
  const oblBy = new Map(L.obligations.map((o) => [o.obligation, o]));
  const draws = (L.largestFreezeDraws ?? []).map((d) => {
    const o = oblBy.get(d.obligation);
    let hShadow = null;
    let hOracle = null;
    if (o?.hourly?.length) {
      const c = o.hourlyColumns;
      const hourT = d.t.slice(0, 13) + ":00:00Z";
      const after = o.hourly.find((h) => h[c.indexOf("t")] >= hourT);
      if (after) {
        hShadow = r6(after[c.indexOf("healthAtShadow")]);
        hOracle = r6(after[c.indexOf("healthAtOracle")]);
      }
    }
    const lim = o ? maxLtvByMarket[o.market] : undefined;
    const floor = lim ? lim.liqLtv / lim.maxLtv : null;
    const kind = d.action === "borrow" ? "borrow" : "withdraw";
    const staleOnly =
      floor !== null && hShadow !== null && hOracle !== null
        ? hOracle >= floor - 1e-9 && hShadow < floor
        : null;
    return {
      obligation: d.obligation,
      t: d.t,
      kind,
      token: d.token,
      usd: r2(d.usd),
      signature: d.signature,
      healthAtOracle: hOracle,
      healthAtShadow: hShadow,
      borrowFloor: floor === null ? null : r6(floor),
      staleOnly,
    };
  });

  const tc = j.timelineColumns;
  const timeline = j.timeline.map((r) => [
    r[tc.indexOf("t")],
    r6(r[tc.indexOf("shadow")]),
    r6(r[tc.indexOf("bandLow")]),
    r6(r[tc.indexOf("bandHigh")]),
    r[tc.indexOf("sources")],
    r6(r[tc.indexOf("oracleXstocks")]),
  ]);

  const out = {
    id: j.id,
    title: j.title,
    question: j.question,
    publishedClaim: j.publishedClaim ?? null,
    script: j.meta.script,
    loansScript: "research/scripts/kamino-loans.ts",
    chart: ev.chart,
    dataset: ev.file,
    generatedAt: j.meta.generatedAt,
    method: j.meta.method,
    times: j.times,
    reference: j.reference,
    markets,
    shadow: {
      pools: j.shadow.sources.length,
      atT1: j.shadow.atT1,
      atT2: j.shadow.atT2,
      freezeLow: j.shadow.freezeLow,
      freezeHigh: j.shadow.freezeHigh,
      weekendRange: j.shadow.weekendRange,
      frozenErrorVsOpenPct: r6(j.shadow.frozenErrorVsOpenPct),
    },
    byWindow: j.byWindow,
    firstPriced: j.firstPriced,
    fiveMinuteMove: j.fiveMinuteMove ?? null,
    timelineColumns: ["t", "shadow", "bandLow", "bandHigh", "sources", "oracle"],
    timeline,
    oracleHourly,
    loans: {
      source: L.source,
      note: L.note,
      loansWithDebt: L.loansWithDebt,
      loansWithHourlyRows: L.loansWithHourlyRows,
      atT1: L.atT1,
      beforeOpen: L.beforeOpen,
      liquidations: L.liquidations.map((x) => ({
        time: x.time,
        obligation: x.obligation,
        repaidUsd: r2(x.repaidUsd),
        seizedUsd: r2(x.seizedUsd),
        seized: x.seized,
        duringFreeze: x.duringFreeze,
        signature: x.signature,
      })),
      liquidationsDuringFreeze: L.liquidationsDuringFreeze.length,
      freezeActionSummary: L.freezeActionSummary,
      draws,
      nearestAtShadow: L.nearestAtShadow,
      hourlyColumns: ["t", "healthAtOracle", "healthAtShadow", "debtUsd"],
      shown: loans,
    },
  };
  await writeFile(`${outDir}${j.id}.json`, JSON.stringify(out));
  list.push({ id: j.id, title: j.title, question: j.question, times: j.times });
  console.log(`${j.id}: ${timeline.length} points, ${loans.length} loans, ${draws.length} draws`);
}
await writeFile(
  `${outDir}index.json`,
  JSON.stringify({ generatedAt: index.meta.generatedAt, script: index.meta.script, events: list }),
);
console.log(`wrote ${outDir}`);
