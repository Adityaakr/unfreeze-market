/**
 * Drawers for one ranked loan, built from the position's own numbers (kept out of the JSON so the
 * ranked table stays small).
 */
import { fmtNum, fmtPct, fmtUsd } from "@/lib/format";
import type { Provenance } from "@/lib/provenance";
import { RECORDER_LOANS_SOURCE, SHADOW_SOURCE } from "./sources";
import type { LenderPosition } from "./types";

export function positionHealthProv(p: LenderPosition, asOf: string | null): Provenance {
  return {
    label: "Health at shadow",
    formula:
      "H = Σ value × θ × (S / O for stocks) / Σ debt × bf\nvalue: the market's own collateral value; θ: liquidation threshold" +
      (p.protocol === "kamino" ? " (obligation average: liquidation limit / deposits)" : ""),
    inputs: [
      { name: "H now (at O)", value: fmtNum(p.health.now, 3) },
      ...p.ratios.map((x) => ({
        name: `${x.asset} S / O`,
        value: `${fmtUsd(x.shadow)} / ${fmtUsd(x.oracle)}`,
        note: `grade ${x.grade ?? "—"}`,
      })),
      { name: "H at shadow", value: fmtNum(p.health.shadow, 3) },
      { name: "H at band low", value: fmtNum(p.health.conservative, 3) },
    ],
    sources: [RECORDER_LOANS_SOURCE, SHADOW_SOURCE],
    asOf,
    note: p.lowConfidence
      ? "A stock leg is grade C or has no shadow price: shown grey, no verdict."
      : undefined,
  };
}

export function positionDistanceProv(
  p: LenderPosition,
  asOf: string | null,
): Provenance | undefined {
  const r = p.ratios.find((x) => x.asset === p.liquidationAsset);
  if (!r || p.distance === null) return undefined;
  return {
    label: `Distance to liquidation, ${r.asset}`,
    formula:
      "p* = (D − Σ other legs × θ) / (n × θ), other stocks at shadow\ndistance = S / p* − 1 (per share, the loan's own market)",
    inputs: [
      { name: "S", value: fmtUsd(r.shadow) },
      { name: "O", value: fmtUsd(r.oracle) },
      { name: "p*", value: fmtUsd(p.liquidationPrice) },
      { name: "Distance", value: fmtPct(p.distance, 1) },
    ],
    sources: [RECORDER_LOANS_SOURCE, SHADOW_SOURCE],
    asOf,
  };
}
