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

const SCALE_MIN = 0.8;
const SCALE_MAX = 3;
const at = (h: number) =>
  ((Math.min(SCALE_MAX, Math.max(SCALE_MIN, h)) - SCALE_MIN) / (SCALE_MAX - SCALE_MIN)) * 100;

/**
 * Health on a scale from 0.8 to 3, banded by `healthLevel`: at risk below 1, watch to 1.15, safe
 * above. The bands are the three risk levels and mean nothing else, so the scale lives here with
 * RiskBadge. The marker is ink; a missing health draws no marker.
 */
export function HealthScale({
  health,
  muted,
  className,
}: {
  health: number | null;
  muted?: boolean;
  className?: string;
}) {
  const shown = health !== null && Number.isFinite(health);
  const bands: [number, number, string][] = [
    [SCALE_MIN, 1, "bg-risk/30"],
    [1, 1.15, "bg-watch/35"],
    [1.15, SCALE_MAX, "bg-safe/25"],
  ];
  return (
    <div
      className={cn("flex flex-col gap-1", className)}
      role="img"
      aria-label={`Health ${shown ? health.toFixed(3) : "not set"}: below 1.00 the loan can be liquidated, 1.00 to 1.15 is watch, above 1.15 is safe`}
    >
      <div className="relative h-2">
        <div className="absolute inset-0 flex overflow-hidden rounded-pill">
          {bands.map(([a, b, tone]) => (
            <span
              key={a}
              className={muted ? "bg-line" : tone}
              style={{ width: `${at(b) - at(a)}%` }}
            />
          ))}
        </div>
        {shown && (
          <span
            className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-ink shadow-[0_1px_3px_rgb(0_0_0/0.25)] transition-[left] duration-200 ease-out"
            style={{ left: `${at(health)}%` }}
          />
        )}
      </div>
      <div className="t-num relative h-3 text-[10px] leading-3 text-muted" aria-hidden>
        <span className="absolute -translate-x-1/2" style={{ left: `${at(1)}%` }}>
          1.00
        </span>
        <span className="absolute -translate-x-1/2" style={{ left: `${at(1.5)}%` }}>
          1.50
        </span>
        <span className="absolute -translate-x-1/2" style={{ left: `${at(2)}%` }}>
          2.00
        </span>
        <span className="absolute right-0">3.00+</span>
      </div>
    </div>
  );
}
