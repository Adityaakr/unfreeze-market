import { cn } from "@/lib/cn";

export type PillTone = "neutral" | "accent" | "ice" | "safe" | "watch" | "risk" | "muted";

const tones: Record<PillTone, string> = {
  neutral: "bg-surface-2 text-body ring-line",
  accent: "bg-lilac-3 text-primary-2 ring-lilac-2",
  ice: "bg-ice/10 text-ice ring-ice/25",
  // Risk tones are for RiskBadge only (docs/design-system.md rule 2).
  safe: "bg-safe-bg text-safe ring-safe/25",
  watch: "bg-watch-bg text-watch ring-watch/25",
  risk: "bg-risk-bg text-risk ring-risk/25",
  muted: "bg-surface-2 text-grey-value ring-line",
};

/** Status pill: text + tint only, never a leading dot. Optional icon on the left. */
export function Pill({
  tone = "neutral",
  className,
  children,
  title,
}: {
  tone?: PillTone;
  className?: string;
  children: React.ReactNode;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1 rounded-pill px-2.5 py-[3px] text-[12px] leading-4 font-medium whitespace-nowrap ring-1 ring-inset",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
