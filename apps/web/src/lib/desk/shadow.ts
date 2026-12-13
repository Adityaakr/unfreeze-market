import "server-only";
import {
  computeShadowPrice,
  DEFAULT_SHADOW_PARAMS,
  weightedMedian,
  dec,
  type Quote,
  type ShadowParams,
  type ShadowPrice,
} from "@unfreeze/engine";
import type { RecLatest, RecQuote } from "./recorder";

/** The recorder caps ticker depth at $2M like pools (docs/decisions.md); the web follows it. */
export const WEB_SHADOW_PARAMS: ShadowParams = {
  ...DEFAULT_SHADOW_PARAMS,
  tickerDepthCapUsd: "2000000",
};

export interface QuoteMeta {
  quote: Quote;
  row: RecQuote;
  basis: "share" | "raw";
}

const ts = (iso: string | null): number | null =>
  iso ? Math.floor(new Date(iso).getTime() / 1000) : null;

/**
 * Map the recorder's input quotes to engine quotes. Pools quote either per share or per raw token
 * (docs/recorder.md, Units): a pool is read as raw when price / reference is closer to the mint
 * multiplier than to 1, the reference being the weighted median of perps and tickers.
 */
export function toEngineQuotes(rows: readonly RecQuote[], nowSec: number): QuoteMeta[] {
  const market: QuoteMeta[] = [];
  for (const r of rows) {
    if (r.source !== "perp" && r.source !== "ticker") continue;
    market.push({
      row: r,
      basis: "share",
      quote: {
        source: r.source,
        id: `${r.venue}:${r.instrument}`,
        price: r.price_usd,
        basis: "share",
        liquidityUsd: r.weight_usd,
        lastTradeAt: ts(r.observed_at),
        anomalous: r.anomaly,
        stale: r.stale,
      },
    });
  }
  const ref = referencePrice(market, nowSec);
  const pools: QuoteMeta[] = [];
  for (const r of rows) {
    if (r.source !== "pool") continue;
    const m = r.multiplier ? Number(r.multiplier) : 1;
    let basis: "share" | "raw" = "share";
    if (ref !== null && m !== 1) {
      const ratio = Number(r.price_usd) / ref;
      if (Math.abs(ratio - m) < Math.abs(ratio - 1)) basis = "raw";
    }
    pools.push({
      row: r,
      basis,
      quote: {
        source: "pool",
        id: r.instrument,
        price: r.price_usd,
        basis,
        multiplier: r.multiplier ?? 1,
        liquidityUsd: r.weight_usd,
        lastTradeAt: ts(r.observed_at),
        anomalous: r.anomaly,
        stale: r.stale,
      },
    });
  }
  return [...market, ...pools];
}

function referencePrice(market: readonly QuoteMeta[], nowSec: number): number | null {
  const s = computeShadowPrice({
    quotes: market.map((m) => m.quote),
    nowSec,
    params: WEB_SHADOW_PARAMS,
  });
  if (s) return s.price.toNumber();
  const live = market.filter((m) => !m.row.stale && !m.row.anomaly);
  if (!live.length) return null;
  return weightedMedian(
    live.map((m) => ({ price: dec(m.row.price_usd), weight: dec(1) })),
  ).toNumber();
}

export interface AssetShadow {
  price: number;
  bandLow: number;
  bandHigh: number;
  grade: "A" | "B" | "C";
  sourceCount: number;
  mix: { perp: number; ticker: number; pool: number; treasury: number } | null;
  totalWeightUsd: number | null;
  method: "engine" | "recorder-v1";
  asOf: string | null;
  engine: ShadowPrice | null;
  quotes: QuoteMeta[];
  minute: string | null;
}

/**
 * Shadow price of one asset: recomputed with @unfreeze/engine from the recorder's quotes. When the
 * market weight is below the treasury activation level (the treasury-company model needs the coin
 * price at the freeze, which the recorder holds), or no quote survives, the recorder's own
 * `recorder-v1` value is used and labelled.
 */
export function assetShadow(
  quotes: readonly RecQuote[],
  minute: string | null,
  latest: RecLatest | undefined,
  nowSec: number,
): AssetShadow | null {
  const metas = toEngineQuotes(quotes, nowSec);
  const quoteNow = minute ? Math.floor(new Date(minute).getTime() / 1000) : nowSec;
  const s = computeShadowPrice({
    quotes: metas.map((m) => m.quote),
    nowSec: Math.max(quoteNow, Math.min(nowSec, quoteNow + 120)),
    params: WEB_SHADOW_PARAMS,
  });
  const thin = s ? s.totalWeightUsd.lt(WEB_SHADOW_PARAMS.treasuryActivationUsd) : true;
  if (s && !(thin && latest)) {
    return {
      price: s.price.toNumber(),
      bandLow: s.bandLow.toNumber(),
      bandHigh: s.bandHigh.toNumber(),
      grade: s.grade,
      sourceCount: s.sourceCount,
      mix: {
        perp: s.sourceMix.perp.toNumber(),
        ticker: s.sourceMix.ticker.toNumber(),
        pool: s.sourceMix.pool.toNumber(),
        treasury: s.sourceMix.treasury.toNumber(),
      },
      totalWeightUsd: s.totalWeightUsd.toNumber(),
      method: "engine",
      asOf: s.asOf ? new Date(s.asOf * 1000).toISOString() : minute,
      engine: s,
      quotes: metas,
      minute,
    };
  }
  if (!latest) return null;
  return {
    price: Number(latest.price),
    bandLow: Number(latest.band_low),
    bandHigh: Number(latest.band_high),
    grade: latest.grade,
    sourceCount: latest.sources,
    mix: s
      ? {
          perp: s.sourceMix.perp.toNumber(),
          ticker: s.sourceMix.ticker.toNumber(),
          pool: s.sourceMix.pool.toNumber(),
          treasury: s.sourceMix.treasury.toNumber(),
        }
      : null,
    totalWeightUsd: s ? s.totalWeightUsd.toNumber() : null,
    method: "recorder-v1",
    asOf: latest.minute,
    engine: s,
    quotes: metas,
    minute,
  };
}
