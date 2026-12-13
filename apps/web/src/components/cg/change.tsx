import { cn } from "@/lib/cn";
import { DASH } from "@/lib/format";

/**
 * A market move in percent (CoinGecko reports percent, not fractions). Up and down use market
 * green and red, which are not the risk colours (safe / watch / at risk stay in RiskBadge).
 */
export function Change({
  pct,
  digits = 2,
  className,
}: {
  pct: number | null | undefined;
  digits?: number;
  className?: string;
}) {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) {
    return <span className={cn("t-num text-muted", className)}>{DASH}</span>;
  }
  const up = pct > 0;
  const flat = Math.abs(pct) < 10 ** -digits / 2;
  return (
    <span
      className={cn(
        "t-num",
        flat ? "text-muted" : up ? "text-emerald-400" : "text-rose-400",
        className,
      )}
    >
      {flat ? "" : up ? "+" : "−"}
      {Math.abs(pct).toFixed(digits)}%
    </span>
  );
}
