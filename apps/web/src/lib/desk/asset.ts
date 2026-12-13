import "server-only";
import { clockAt } from "./clock";
import { buildRow } from "./desk";
import { oracleReadings } from "./oracles";
import { recorder } from "./recorder";
import { assetShadow } from "./shadow";
import type { AssetDetail, SourceRow } from "./types";
import { fmtPct, fmtUsd } from "@/lib/format";

const REASONS: Record<string, string> = {
  stale: "stale (no trade for 10 min on a perp, 30 min on a pool or venue)",
  anomalous: "flagged anomalous by CoinGecko",
  "min-reserve": "pool under $25k of reserves",
  "no-weight": "no liquidity to weight it",
  "bad-price": "no valid price",
};

const SOURCE_ENDPOINT = {
  perp: "CoinGecko /derivatives?rwa_ids={id}&contract_type=perpetual",
  ticker: "CoinGecko /rwas/{id}/tickers?depth=true",
  pool: "CoinGecko /onchain/networks/solana/pools/multi/{pools}",
  treasury: "CoinGecko /public_treasury/{entity_id} + /simple/price",
} as const;

export function venueLabel(row: {
  source: string;
  venue: string;
  extra: Record<string, unknown> | null;
}) {
  const name = row.extra && typeof row.extra.market === "string" ? row.extra.market : null;
  const pool = row.extra && typeof row.extra.name === "string" ? row.extra.name : null;
  if (row.source === "pool") return `${row.venue}${pool ? ` · ${pool}` : ""}`;
  return name ?? row.venue;
}

export async function buildLiveAsset(asset: string, now = new Date()): Promise<AssetDetail | null> {
  const nowSec = Math.floor(now.getTime() / 1000);
  const [latest, quotes, oracle, series, oracleSeries] = await Promise.all([
    recorder.latest(),
    recorder.quotes(asset),
    oracleReadings(),
    recorder.shadow(asset).catch(() => []),
    recorder.oracle(asset).catch(() => []),
  ]);
  const l = latest.find((x) => x.asset === asset);
  if (!l && quotes.rows.length === 0) return null;
  const s = assetShadow(quotes.rows, quotes.minute, l, nowSec);
  const row = buildRow(asset, s, oracle.reads, now);

  const sources: SourceRow[] = [];
  const e = s?.engine ?? null;
  const total = e ? e.totalWeightUsd.toNumber() : 0;
  const dropped = new Map((e?.dropped ?? []).map((d) => [d.id, d.reason]));
  const used = new Map((e?.used ?? []).map((u) => [u.id, u]));
  for (const m of s?.quotes ?? []) {
    const u = used.get(m.quote.id);
    const reason = dropped.get(m.quote.id);
    const mult = m.row.multiplier ? Number(m.row.multiplier) : 1;
    const price = u ? u.price.toNumber() : Number(m.row.price_usd) / (m.basis === "raw" ? mult : 1);
    const weight = u ? u.weight.toNumber() : 0;
    const age = m.row.observed_at
      ? Math.max(0, nowSec - new Date(m.row.observed_at).getTime() / 1000)
      : null;
    const src = m.quote.source as SourceRow["source"];
    sources.push({
      source: src,
      venue: venueLabel(m.row),
      instrument: m.row.instrument,
      price,
      weightUsd: weight,
      weightShare: total > 0 ? weight / total : 0,
      observedAt: m.row.observed_at,
      ageSec: age,
      basis: m.basis,
      status: u ? "used" : "dropped",
      reason: reason ? (REASONS[reason] ?? reason) : undefined,
      prov: {
        label: `${venueLabel(m.row)} ${m.row.instrument}`,
        formula:
          m.basis === "raw"
            ? "per-share price = quoted price / mint multiplier m (pool quotes the raw token)"
            : "per-share price = quoted price (already per share)",
        inputs: [
          { name: "Quoted price", value: fmtUsd(Number(m.row.price_usd), 4) },
          ...(m.row.multiplier ? [{ name: "Multiplier m", value: m.row.multiplier }] : []),
          { name: "Per share", value: fmtUsd(price, 4) },
          {
            name: "Liquidity",
            value: fmtUsd(m.row.weight_usd ? Number(m.row.weight_usd) : null, 0),
            note: m.row.weight_basis ?? undefined,
          },
          { name: "Weight after cap", value: fmtUsd(weight, 0) },
          {
            name: "Share of total weight",
            value: fmtPct(total > 0 ? weight / total : null, 2, false),
          },
          {
            name: "Status",
            value: u ? "used" : `dropped: ${reason ? (REASONS[reason] ?? reason) : "—"}`,
          },
        ],
        sources: [SOURCE_ENDPOINT[src]],
        asOf: m.row.observed_at,
        note: "Data by CoinGecko API",
      },
    });
  }
  sources.sort(
    (a, b) =>
      Number(b.status === "used") - Number(a.status === "used") || b.weightUsd - a.weightUsd,
  );
  const dropCounts = new Map<string, number>();
  for (const d of e?.dropped ?? []) dropCounts.set(d.reason, (dropCounts.get(d.reason) ?? 0) + 1);

  // Oracle series for the headline market, per share.
  const head = oracle.reads.find((o) => o.reserve === row.markets[0]?.reserve);
  const oByMinute = new Map<string, number>();
  if (head)
    for (const p of oracleSeries)
      if (p.account === head.reserve)
        oByMinute.set(p.minute, Number(p.price) / (head.multiplier || 1));
  const stride = Math.max(1, Math.ceil(series.length / 240));
  return {
    mode: "live",
    clock: clockAt(now),
    row,
    sources,
    dropped: [...dropCounts].map(([reason, count]) => ({
      reason: REASONS[reason] ?? reason,
      count,
    })),
    series: series
      .filter((_, i) => i % stride === 0 || i === series.length - 1)
      .map((p) => ({
        t: p.minute,
        shadow: Number(p.price),
        low: Number(p.band_low),
        high: Number(p.band_high),
        oracle: oByMinute.get(p.minute) ?? null,
      })),
    notice: oracle.fallback
      ? "Oracle prices from the recorder's latest minute read of the same feeds; the direct chain read is still loading."
      : null,
  };
}
