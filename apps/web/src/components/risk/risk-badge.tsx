import { cn } from "@/lib/cn";

export type RiskLevel = "safe" | "watch" | "at-risk";

const styles: Record<RiskLevel, string> = {
  safe: "bg-safe-bg text-safe ring-safe/25",
  watch: "bg-watch-bg text-watch ring-watch/25",
  "at-risk": "bg-risk-bg text-risk ring-risk/25",
};

const labels: Record<RiskLevel, string> = { safe: "Safe", watch: "Watch", "at-risk": "At risk" };

/**
 * The only component allowed to use the three risk colours. Each colour has one meaning. Status
 * is text + tint only: no leading dot.
 * `muted` renders grey for low-confidence (grade C) inputs, which never drive advice.
 */
export function RiskBadge({
  level,
  muted,
  children,
  className,
}: {
  level: RiskLevel;
  muted?: boolean;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-pill px-2.5 py-[3px] text-[12px] leading-4 font-medium whitespace-nowrap ring-1 ring-inset",
        muted ? "bg-soft-2 text-grey-value ring-line" : styles[level],
        className,
      )}
    >
      {children ?? labels[level]}
    </span>
  );
}

/** Map a health factor to a level: < 1 at risk, 1–1.15 watch (spec watch list), above safe. */
export function healthLevel(health: number | null | undefined): RiskLevel | null {
  if (health === null || health === undefined || !Number.isFinite(health)) return null;
  if (health < 1) return "at-risk";
  if (health < 1.15) return "watch";
  return "safe";
}
