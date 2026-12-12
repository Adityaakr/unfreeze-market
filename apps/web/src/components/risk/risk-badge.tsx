import { cn } from "@/lib/cn";

export type RiskLevel = "safe" | "watch" | "at-risk";

const styles: Record<RiskLevel, string> = {
  safe: "bg-safe-bg text-safe ring-safe/30",
  watch: "bg-watch-bg text-watch ring-watch/30",
  "at-risk": "bg-risk-bg text-risk ring-risk/30",
};

const labels: Record<RiskLevel, string> = { safe: "Safe", watch: "Watch", "at-risk": "At risk" };

/**
 * The only component allowed to use the three risk colours. Each colour has one meaning.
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
        "inline-flex items-center gap-1.5 rounded-pill px-2.5 py-0.5 text-[12px] leading-[18px] font-medium ring-1 ring-inset",
        muted ? "bg-soft text-grey-value ring-line" : styles[level],
        className,
      )}
    >
      <span
        className={cn("size-1.5 rounded-full", muted ? "bg-grey-value" : "bg-current")}
        aria-hidden
      />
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
