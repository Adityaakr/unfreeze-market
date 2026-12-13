import "server-only";
import lenderSnapshot from "@/data/demo/lender.json";
import { marketSafeLtv } from "@/lib/track";
import { cached } from "@/lib/desk/cache";
import { loadDesk } from "@/lib/desk/load";
import { recorder } from "@/lib/desk/recorder";
import type { DataMode } from "@/lib/desk/types";
import { computeLender, DEFAULT_MARKET, type LenderFull, type RecLoanRow } from "./core";
import type { LenderData } from "./types";

/**
 * Lender screen data. Live: the recorder's latest loan snapshot (Kamino obligations and Jupiter Lend
 * positions, refreshed every 10 and 30 minutes) restated at the Desk's live shadow prices. Demo: a
 * recorded snapshot of the derived numbers (scripts/demo-lender.mjs). A live failure falls back to
 * the demo snapshot with a notice.
 */
interface LenderSnapshot {
  takenAt: string;
  markets: Record<string, { data: LenderData }>;
}
const SNAP = lenderSnapshot as unknown as LenderSnapshot;
export const LENDER_DEMO_TAKEN_AT = SNAP.takenAt;

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function marketParam(v: string | string[] | null | undefined): string {
  const s = Array.isArray(v) ? v[0] : v;
  return s && /^[a-z0-9-]{2,40}$/.test(s) ? s : DEFAULT_MARKET;
}

function demoLender(market: string, notice: string | null = null): LenderFull {
  const m = SNAP.markets[market] ?? SNAP.markets[DEFAULT_MARKET] ?? Object.values(SNAP.markets)[0];
  if (!m) throw new Error("demo lender snapshot is empty");
  // Demo keeps each market's lowest-health loans only (the CSV in demo mode lists those).
  // The weekend-safe LTV is derived from the snapshot's own shadow, oracle and grade.
  const assets = m.data.assets.map((a) => {
    const safe = marketSafeLtv(a.asset, m.data.market.key, a.shadow, a.oracle, a.grade);
    return {
      ...a,
      safeLtv: safe?.safeLtv ?? null,
      maxLtv: safe?.maxLtv ?? null,
      prov: { ...a.prov, ...(safe ? { safeLtv: safe.prov } : {}) },
    };
  });
  return { data: { ...m.data, assets, mode: "demo", notice }, allPositions: m.data.positions };
}

async function liveLender(market: string): Promise<LenderFull> {
  return cached(`lender:${market}`, 60_000, async () => {
    const [desk, loans, assets] = await Promise.all([
      loadDesk("live"),
      recorder.loans() as unknown as Promise<RecLoanRow[]>,
      recorder.assets().catch(() => []),
    ]);
    if (desk.mode !== "live") throw new Error(desk.notice ?? "live shadow prices unavailable");
    return computeLender({
      mode: "live",
      clock: desk.clock,
      rows: desk.rows,
      loans,
      pools: assets.map((a) => ({ asset: a.asset, pools: a.pools ?? [] })),
      marketKey: market,
      notice: desk.notice,
    });
  });
}

export async function loadLenderFull(mode: DataMode, market: string): Promise<LenderFull> {
  if (mode === "demo") return demoLender(market);
  try {
    return await liveLender(market);
  } catch (e) {
    return demoLender(market, `Live data unavailable (${msg(e)}). Showing the recorded snapshot.`);
  }
}

export async function loadLender(mode: DataMode, market: string): Promise<LenderData> {
  return (await loadLenderFull(mode, market)).data;
}
