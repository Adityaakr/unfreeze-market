"use client";

import { cn } from "@/lib/cn";
import { fmtCountdown, weekendClock } from "@/lib/weekend";
import { Icon } from "./icon";
import { useNow } from "./use-now";

/** Live pill: "Oracle frozen · unfreezes in 17h 42m" or "Markets open · next freeze in 2d 3h". */
export function FreezeStatus({
  className,
  compact,
  tone = "site",
}: {
  className?: string;
  compact?: boolean;
  /** site: glass pill on the light homepage. app: dark top-bar chip. */
  tone?: "site" | "app";
}) {
  const now = useNow(30_000);
  let label = "Weekend clock";
  let frozen = false;
  if (now) {
    const c = weekendClock(now);
    frozen = c.frozen;
    label = c.frozen
      ? `Oracle frozen · unfreezes in ${fmtCountdown(c.t1.getTime() - now.getTime())}`
      : `Oracle live · next freeze in ${fmtCountdown(c.freezeAt.getTime() - now.getTime())}`;
    if (compact)
      label = c.frozen
        ? `T1 in ${fmtCountdown(c.t1.getTime() - now.getTime())}`
        : `Freeze in ${fmtCountdown(c.freezeAt.getTime() - now.getTime())}`;
  }
  return (
    <span
      className={cn(
        tone === "app"
          ? "inline-flex h-11 items-center gap-2 rounded-[13px] border border-line bg-surface px-3.5 text-[13px] leading-5 text-ink"
          : "inline-flex items-center gap-2 rounded-tag bg-glass px-[14px] py-[7px] text-[14px] leading-5 text-ink shadow-tag backdrop-blur-sm",
        className,
      )}
      suppressHydrationWarning
      title={
        frozen
          ? "Lending oracles hold Friday's price until T1 (Sun 20:00 ET)"
          : "Oracles are pricing"
      }
    >
      <Icon
        name={frozen ? "snow" : "clock"}
        className={cn(
          "size-4",
          frozen ? (tone === "app" ? "text-ice" : "text-primary") : "text-sky",
        )}
      />
      <span className="t-num">{label}</span>
    </span>
  );
}
