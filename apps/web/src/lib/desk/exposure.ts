import "server-only";
import exposureSnapshot from "@/data/demo/exposure.json";
import { computeExposure, type ExposureSummary } from "./exposure-core";
import { recorder } from "./recorder";
import type { DeskRow } from "./types";

export function gapsOf(rows: DeskRow[]): Record<string, number | null> {
  return Object.fromEntries(rows.map((r) => [r.asset, r.gap]));
}

/** Live: the recorder's latest loan snapshot restated at each stock's live gap. Null on failure. */
export async function liveExposure(rows: DeskRow[]): Promise<ExposureSummary | null> {
  try {
    return computeExposure(await recorder.loans(), gapsOf(rows));
  } catch {
    return null;
  }
}

/** Demo: computed once from the recorder's loans at the demo snapshot's gaps (scripts/demo-exposure.mjs). */
export function demoExposure(): ExposureSummary {
  return exposureSnapshot as unknown as ExposureSummary;
}
