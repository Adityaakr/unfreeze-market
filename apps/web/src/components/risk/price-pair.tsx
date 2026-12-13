import { cn } from "@/lib/cn";
import { fmtPct, fmtUsd } from "@/lib/format";
import type { Provenance } from "@/lib/provenance";
import { NumberDrawer } from "./number-drawer";

export type Grade = "A" | "B" | "C";

/**
 * The two prices always appear together: oracle on the left, shadow on the right, same unit
 * (USD per share). Grade C shadow prices render grey.
 */
export function PricePair({
  oracle,
  shadow,
  band,
  grade,
  oracleUpdatedAt,
  oracleProvenance,
  shadowProvenance,
  size = "md",
  className,
}: {
  oracle: number | null;
  shadow: number | null;
  band?: [number, number] | null;
  grade?: Grade | null;
  oracleUpdatedAt?: string | null;
  oracleProvenance?: Provenance;
  shadowProvenance?: Provenance;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const gap = oracle !== null && shadow !== null && oracle !== 0 ? shadow / oracle - 1 : null;
  const big =
    size === "lg"
      ? "text-[28px] leading-9"
      : size === "md"
        ? "text-[20px] leading-7"
        : "text-[15px] leading-5";
  const greyShadow = grade === "C";
  return (
    <div className={cn("grid grid-cols-[1fr_auto_1fr] items-end gap-3", className)}>
      <div className="min-w-0">
        <div className="text-[12px] leading-4 text-muted">Oracle (frozen)</div>
        <NumberDrawer
          provenance={oracleProvenance}
          className={cn("t-num font-medium text-ink", big)}
        >
          {fmtUsd(oracle)}
        </NumberDrawer>
        {oracleUpdatedAt !== undefined && (
          <div className="t-num truncate text-[11px] leading-4 text-muted">
            upd{" "}
            {oracleUpdatedAt
              ? new Date(oracleUpdatedAt).toISOString().slice(5, 16).replace("T", " ")
              : "—"}
          </div>
        )}
      </div>
      <div className="flex flex-col items-center pb-1">
        <span
          className={cn(
            "t-num rounded-pill bg-lilac-3 px-2 py-[3px] text-[12px] leading-4 font-medium ring-1 ring-lilac-2 ring-inset",
            greyShadow ? "text-grey-value" : "text-primary-2",
          )}
          title="Gap = shadow / oracle − 1"
        >
          {fmtPct(gap)}
        </span>
      </div>
      <div className="min-w-0 text-right">
        <div className="text-[12px] leading-4 text-muted">
          Shadow{grade ? <span className="t-num"> · {grade}</span> : null}
        </div>
        <NumberDrawer
          provenance={shadowProvenance}
          className={cn("t-num font-medium", big, greyShadow ? "text-grey-value" : "text-ink")}
        >
          {fmtUsd(shadow)}
        </NumberDrawer>
        {band !== undefined && (
          <div className="t-num truncate text-[11px] leading-4 text-muted">
            {band ? `${fmtUsd(band[0])} – ${fmtUsd(band[1])}` : "—"}
          </div>
        )}
      </div>
    </div>
  );
}
