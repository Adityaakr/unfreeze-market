import "server-only";
import { isIdleOracle } from "@unfreeze/engine";
import { cached } from "./cache";
import type { LoanRow } from "./exposure-core";

/**
 * Read-only client for the recorder's API (apps/recorder, docs/recorder.md). The recorder holds the
 * CoinGecko key; the web app never needs it for the Desk.
 */
export const RECORDER_URL = (
  process.env.RECORDER_API_URL ?? "https://recorder-production-0e34e716.up.railway.app"
).replace(/\/$/, "");

async function get<T>(path: string, timeoutMs = 12_000): Promise<T> {
  const res = await fetch(`${RECORDER_URL}${path}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`recorder ${path}: ${res.status}`);
  return (await res.json()) as T;
}

export interface RecLatest {
  asset: string;
  minute: string;
  method: string;
  price: string;
  band_low: string;
  band_high: string;
  grade: "A" | "B" | "C";
  sources: number;
  oracle_price: string | null;
  oracle_protocol: string | null;
  gap_pct: string | null;
  oracle_updated_at: string | null;
}

export interface RecQuote {
  minute: string;
  source: "perp" | "ticker" | "pool" | "token_price" | "coin" | "treasury" | "rwa_aggregate";
  venue: string;
  instrument: string;
  coin_id: string | null;
  price_usd: string;
  multiplier: string | null;
  weight_basis: string | null;
  weight_usd: string | null;
  observed_at: string | null;
  stale: boolean;
  anomaly: boolean;
  extra: Record<string, unknown> | null;
}

export interface RecShadowPoint {
  minute: string;
  method: string;
  price: string;
  band_low: string;
  band_high: string;
  grade: string;
  sources: number;
  oracle_price: string | null;
  gap_pct: string | null;
}

export interface RecOraclePoint {
  minute: string;
  protocol: "kamino" | "jupiter";
  market: string;
  account: string;
  symbol: string;
  price: string;
  oracle_updated_at: string | null;
}

/**
 * Recorder rows written before it read Kamino's Scope feed (13 Dec 2026) can hold an idle
 * reserve's months-old cached price (Opening Bell GLXY: $21.05 from 8 Oct). Not a freeze: skip it.
 */
export function idleAt(updatedAt: string | null | undefined, minute: string): boolean {
  if (!updatedAt) return false;
  const at = Math.floor(new Date(updatedAt).getTime() / 1000);
  return Number.isFinite(at) && isIdleOracle(at, Math.floor(new Date(minute).getTime() / 1000));
}

export interface RecAsset {
  asset: string;
  rwa_id: string;
  name: string;
  kind: string;
  treasury_entity: string | null;
  solana_tokens: { mint: string; coinId: string; issuer: string; symbol: string }[];
  pools: { dex: string; mint: string; name: string; pool: string; reserveUsd: number }[];
}

export const recorder = {
  health: () =>
    cached("rec:health", 30_000, () =>
      get<{ ok: boolean; lastMinute: string | null; ageSec: number | null }>(
        "/health",
        6_000,
      ).catch(() => ({ ok: false, lastMinute: null, ageSec: null })),
    ),
  latest: () =>
    cached(
      "rec:latest",
      30_000,
      async () => (await get<{ rows: RecLatest[] }>("/api/latest")).rows,
    ),
  quotes: (asset: string) =>
    cached(`rec:quotes:${asset}`, 45_000, async () => {
      const r = await get<{ minute: string | null; rows: RecQuote[] }>(
        `/api/quotes?asset=${encodeURIComponent(asset)}`,
      );
      return r;
    }),
  shadow: (asset: string) =>
    cached(`rec:shadow:${asset}`, 60_000, async () => {
      const r = await get<{ rows: RecShadowPoint[] }>(
        `/api/shadow?asset=${encodeURIComponent(asset)}`,
      );
      return r.rows;
    }),
  oracle: (asset: string) =>
    cached(`rec:oracle:${asset}`, 60_000, async () => {
      const r = await get<{ rows: RecOraclePoint[] }>(
        `/api/oracle?asset=${encodeURIComponent(asset)}`,
      );
      return r.rows.filter((x) => !idleAt(x.oracle_updated_at, x.minute));
    }),
  assets: () => cached("rec:assets", 30 * 60_000, () => get<RecAsset[]>("/api/assets")),
  /**
   * Latest open-loan snapshot of each protocol (~3k loans, ~4 MB): cached 10 min, the recorder's
   * Kamino snapshot cadence (Jupiter Lend is every 30 min).
   */
  loans: () =>
    cached(
      "rec:loans",
      10 * 60_000,
      async () => (await get<{ rows: LoanRow[] }>("/api/loans", 20_000)).rows,
    ),
};
