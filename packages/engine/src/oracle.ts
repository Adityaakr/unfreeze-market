import { checkpoints } from "./calendar";

/**
 * How a market's oracle behaves right now.
 * - frozen: inside the freeze and not updated for longer than `maxAgeSec`: the cliff case.
 * - live: inside the freeze but still updating (a weekend feed): lag mode, no cliff.
 * - fresh: outside the freeze and updating normally.
 * - stale: outside the freeze but not updated for longer than `maxAgeSec`.
 */
export type OracleMode = "frozen" | "live" | "fresh" | "stale";

export function oracleMode(lastUpdateSec: number, nowSec: number, maxAgeSec = 30 * 60): OracleMode {
  const age = nowSec - lastUpdateSec;
  const frozenWindow = checkpoints(nowSec).phase === "frozen";
  if (frozenWindow) return age > maxAgeSec ? "frozen" : "live";
  return age > maxAgeSec ? "stale" : "fresh";
}

/** Two reads of one oracle some minutes apart: did the price or its timestamp move? */
export function oracleMoved(
  a: { price: string; lastUpdateSec: number },
  b: { price: string; lastUpdateSec: number },
): boolean {
  return a.price !== b.price || a.lastUpdateSec !== b.lastUpdateSec;
}

/**
 * A reserve price not refreshed for a week is an idle reserve's last snapshot, not a weekend
 * freeze: the longest US market closure (a holiday weekend) is about four days. Example: Kamino's
 * Opening Bell GLXY reserve ($15 supplied, no loans) last refreshed on 8 Oct 2026 and still showed
 * $21.05 in December while GLXY traded near $9.4.
 */
export const ORACLE_IDLE_SEC = 7 * 24 * 3600;

/** True when an oracle's last update is older than `maxAgeSec`: compute no gap against it. */
export function isIdleOracle(
  lastUpdateSec: number | null,
  nowSec: number,
  maxAgeSec = ORACLE_IDLE_SEC,
): boolean {
  return lastUpdateSec !== null && nowSec - lastUpdateSec > maxAgeSec;
}
