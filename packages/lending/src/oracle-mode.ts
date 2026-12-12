import type { OracleMode, OracleReading } from "./types.js";

/** A price unchanged for longer than this is treated as frozen (live feeds move every minute). */
export const FROZEN_AFTER_SEC = 15 * 60;

/** Frozen (cliff) when the price has not changed for 15 minutes, live (lag) otherwise. */
export function classifyOracle(lastPriceChangeTs: number | null, nowSec: number): OracleMode {
  if (lastPriceChangeTs === null || !Number.isFinite(lastPriceChangeTs) || lastPriceChangeTs <= 0)
    return "unknown";
  return nowSec - lastPriceChangeTs > FROZEN_AFTER_SEC ? "frozen" : "live";
}

/**
 * Two reads of the same oracle some minutes apart: an unchanged price across the gap means
 * frozen, a changed one means live. Used for the empirical weekend check.
 */
export function compareReadings(a: OracleReading, b: OracleReading): OracleMode {
  if (a.reserve !== b.reserve) throw new Error("readings are for different oracles");
  return a.priceUsd === b.priceUsd ? "frozen" : "live";
}
