import "server-only";
import { guardGrade, isIdleOracle } from "@unfreeze/engine";
import { clockAt, marketMode } from "./clock";
import { ASSET_NAMES, oracleReadings, type OracleRead } from "./oracles";
import { recorder, type RecLatest } from "./recorder";
import { assetShadow, type AssetShadow } from "./shadow";
import type { DeskData, DeskRow, MarketOracle, MarketMode } from "./types";
import { fmtPct, fmtUsd } from "@/lib/format";
import type { Provenance } from "@/lib/provenance";

const ATTR = "Data by CoinGecko API";
const usd = (n: number | null) => fmtUsd(n, n !== null && Math.abs(n) < 10 ? 4 : 2);

/** Market order on the Desk: Kamino xStocks first (the largest), then the rest. */
const MARKET_ORDER = [
  "5wJeMrUYECGq41fxRESKALVcHnNX26TAWy4W98yULsua",
  "8BNUWRSibVasaAmhYpBCFpGgMisGKfVAf9ho3Cmf6vjr",
  "CF32kn7AY8X1bW7ZkGcHc4X9ZWTxqKGCJk6QwrQkDcdw",
  "B7a2Dmdnfg8zfZX2814d6Xo6ctxs22jnTuCcjTq5KcPD",
];

function marketRank(o: OracleRead): number {
  const i = MARKET_ORDER.indexOf(o.market);
  return i >= 0 ? i : o.protocol === "jupiter" ? 10 + o.marketName.length / 100 : 20;
}

export function shadowProvenance(asset: string, s: AssetShadow): Provenance {
  const mix = s.mix
    ? `perps ${fmtPct(s.mix.perp, 0, false)} · venues ${fmtPct(s.mix.ticker, 0, false)} · Solana pools ${fmtPct(s.mix.pool, 0, false)}${s.mix.treasury > 0 ? ` · treasury model ${fmtPct(s.mix.treasury, 0, false)}` : ""}`
    : "—";
  return {
    label: `${asset} shadow price`,
    formula:
      "S = weighted median of per-share quotes q_i / m_i\n" +
      "w: pool reserve (cap $2M) · venue 2% depth (cap $2M) · perp open interest (cap $20M)\n" +
      "band = weighted 10th–90th percentile\n" +
      "grade A: ≥3 sources incl. a perp, band < 1% · B: ≥2 sources, band ≤ 3% · else C",
    inputs: [
      { name: "Live sources", value: String(s.sourceCount) },
      { name: "Band", value: `${usd(s.bandLow)} – ${usd(s.bandHigh)}` },
      {
        name: "Band width",
        value: fmtPct((s.bandHigh - s.bandLow) / s.price, 2, false),
      },
      { name: "Weight by source", value: mix },
      {
        name: "Method",
        value: s.method === "engine" ? "@unfreeze/engine computeShadowPrice" : "recorder-v1",
        note:
          s.method === "engine"
            ? "Recomputed from the recorder's minute quotes"
            : "Recorder's own value (thin market or treasury model)",
      },
    ],
    sources: [
      "CoinGecko /derivatives?rwa_ids={id}&contract_type=perpetual",
      "CoinGecko /rwas/{id}/tickers?depth=true",
      "CoinGecko /onchain/networks/solana/pools/multi/{pools}",
      `Unfreeze recorder /api/quotes?asset=${asset}`,
    ],
    asOf: s.asOf,
    note: `${ATTR}. The shadow price, band and grade are computed by Unfreeze.${s.grade === "C" ? " Grade C: shown grey, never drives advice." : ""}`,
  };
}

export function oracleProvenance(o: OracleRead, mode: MarketMode): Provenance {
  return {
    label: `${o.symbol} oracle on ${o.marketName}`,
    formula: "per-share price = price per protocol unit / Token-2022 Scaled UI multiplier",
    inputs: [
      { name: "Price per share", value: usd(o.pricePerShare) },
      { name: "Multiplier", value: String(o.multiplier) },
      { name: "Last price change", value: o.lastChange ?? "—" },
      { name: "Last refresh", value: o.lastRefresh ?? "—", note: "Crank time, not the price time" },
      {
        name: "Mode",
        value: mode,
        note: "frozen: unchanged for 30 min inside the freeze · live: still updating (lag mode) · stale: no refresh for over a week (idle reserve), so no gap is computed",
      },
    ],
    sources: [
      o.source,
      o.protocol === "kamino" ? `Kamino reserve ${o.reserve}` : `Jupiter Lend vault ${o.reserve}`,
    ],
    asOf: o.readAt,
  };
}

function gapProvenance(asset: string, s: AssetShadow | null, o: OracleRead | null): Provenance {
  return {
    label: `${asset} gap`,
    formula: "g = S / O − 1 (both per share, same unit)",
    inputs: [
      { name: "S (shadow)", value: usd(s?.price ?? null) },
      { name: "O (oracle)", value: usd(o?.pricePerShare ?? null), note: o?.marketName },
    ],
    sources: ["Shadow: CoinGecko API via the recorder", o ? o.source : "—"],
    asOf: s?.asOf ?? null,
    note: "Negative: the frozen price sits above the market, so loans look healthier than they are.",
  };
}

function sourcesProvenance(asset: string, s: AssetShadow | null): Provenance {
  return {
    label: `${asset} source mix`,
    formula: "share of total weight by source type, after filters",
    inputs: s?.mix
      ? [
          { name: "Equity perps", value: fmtPct(s.mix.perp, 1, false) },
          { name: "Off-Solana venues (RWA tickers)", value: fmtPct(s.mix.ticker, 1, false) },
          { name: "Solana pools", value: fmtPct(s.mix.pool, 1, false) },
          { name: "Treasury model", value: fmtPct(s.mix.treasury, 1, false) },
          { name: "Total weight", value: fmtUsd(s.totalWeightUsd, 0) },
        ]
      : [{ name: "Mix", value: "—" }],
    sources: ["CoinGecko /derivatives", "CoinGecko /rwas/{id}/tickers", "CoinGecko onchain pools"],
    asOf: s?.asOf ?? null,
    note: ATTR,
  };
}

export function buildRow(
  asset: string,
  s: AssetShadow | null,
  oracles: OracleRead[],
  now: Date,
): DeskRow {
  const nowSec = Math.floor(now.getTime() / 1000);
  const idle = (o: OracleRead) => {
    const t = o.lastRefresh ?? o.lastChange;
    return isIdleOracle(t ? Math.floor(new Date(t).getTime() / 1000) : null, nowSec);
  };
  // Idle oracles (no refresh for a week) sort last and carry no gap: they are a dead reserve's
  // snapshot, not a weekend freeze.
  const mine = oracles
    .filter((o) => o.asset === asset)
    .sort((a, b) => Number(idle(a)) - Number(idle(b)) || marketRank(a) - marketRank(b));
  const markets: MarketOracle[] = mine.map((o) => {
    const stale = idle(o);
    const mode = stale
      ? "stale"
      : marketMode(o.lastChange, o.mode === "unknown" ? "unknown" : o.mode, now);
    const gap = s && o.pricePerShare > 0 && !stale ? s.price / o.pricePerShare - 1 : null;
    return {
      protocol: o.protocol,
      market: o.market,
      marketName: o.marketName,
      reserve: o.reserve,
      symbol: o.symbol,
      oracle: o.pricePerShare || null,
      lastChange: o.lastChange ?? o.lastRefresh,
      mode,
      gap,
      prov: { oracle: oracleProvenance(o, mode), gap: gapProvenance(asset, s, o) },
    };
  });
  const head = markets[0] ?? null;
  const headRead = mine[0] ?? null;
  return {
    asset,
    name: ASSET_NAMES[asset] ?? asset,
    shadow: s?.price ?? null,
    band: s ? [s.bandLow, s.bandHigh] : null,
    grade: s ? guardGrade(s.grade, head?.gap ?? null, s.sourceCount) : null,
    sources: s?.sourceCount ?? null,
    mix: s?.mix ?? null,
    oracle: head?.oracle ?? null,
    oracleUpdatedAt: head?.lastChange ?? null,
    gap: head?.gap ?? null,
    mode: head?.mode ?? "unknown",
    markets,
    method: s?.method ?? null,
    asOf: s?.asOf ?? null,
    prov: {
      shadow: s
        ? shadowProvenance(asset, s)
        : {
            label: `${asset} shadow price`,
            formula: "—",
            inputs: [],
            sources: [],
            note: "No live source",
          },
      oracle: headRead
        ? oracleProvenance(headRead, head!.mode)
        : { label: `${asset} oracle`, formula: "—", inputs: [], sources: [] },
      gap: gapProvenance(asset, s, headRead),
      sources: sourcesProvenance(asset, s),
    },
  };
}

/** Shadow for every recorded asset, recomputed from quotes (cached per asset). */
export async function allShadows(
  latest: RecLatest[],
  now: Date,
): Promise<Map<string, AssetShadow | null>> {
  const out = new Map<string, AssetShadow | null>();
  const nowSec = Math.floor(now.getTime() / 1000);
  await Promise.all(
    latest.map(async (l) => {
      try {
        const q = await recorder.quotes(l.asset);
        out.set(l.asset, assetShadow(q.rows, q.minute, l, nowSec));
      } catch {
        out.set(l.asset, assetShadow([], null, l, nowSec));
      }
    }),
  );
  return out;
}

export async function buildLiveDesk(now = new Date()): Promise<DeskData> {
  const [latest, oracle, health] = await Promise.all([
    recorder.latest(),
    oracleReadings(),
    recorder.health(),
  ]);
  const shadows = await allShadows(latest, now);
  const assets = [...new Set([...latest.map((l) => l.asset), ...oracle.reads.map((o) => o.asset)])];
  const rows = assets
    .map((a) => buildRow(a, shadows.get(a) ?? null, oracle.reads, now))
    // Collateral assets first (those with a lending oracle), then by absolute gap.
    .sort(
      (a, b) =>
        Number(b.markets.length > 0) - Number(a.markets.length > 0) ||
        Math.abs(b.gap ?? 0) - Math.abs(a.gap ?? 0),
    );
  const notices: string[] = [];
  if (oracle.fallback)
    notices.push(
      "Oracle prices from the recorder's latest minute read of the same feeds; the direct chain read is still loading.",
    );
  if (health.ageSec !== null && health.ageSec > 15 * 60)
    notices.push(`Recorder's last tick is ${Math.round(health.ageSec / 60)} min old.`);
  return {
    mode: "live",
    clock: clockAt(now),
    rows,
    notice: notices.join(" ") || null,
    recorder: { lastMinute: health.lastMinute, ageSec: health.ageSec },
  };
}
