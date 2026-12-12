"use client";

import { cn } from "@/lib/cn";
import { fmtCountdown, weekendClock } from "@/lib/weekend";
import { useNow } from "./use-now";

/** Live pill: "Oracle frozen · unfreezes in 17h 42m" or "Markets open · next freeze in 2d 3h". */
export function FreezeStatus({ className, compact }: { className?: string; compact?: boolean }) {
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
        "inline-flex items-center gap-2 rounded-tag bg-glass px-[14px] py-[7px] text-[14px] leading-5 text-ink shadow-tag backdrop-blur-sm",
        className,
      )}
      suppressHydrationWarning
    >
      <span className="relative flex size-2">
        <span
          className={cn(
            "absolute inline-flex size-full animate-ping rounded-full opacity-60",
            frozen ? "bg-primary" : "bg-sky",
          )}
        />
        <span
          className={cn(
            "relative inline-flex size-2 rounded-full",
            frozen ? "bg-primary" : "bg-sky",
          )}
        />
      </span>
      <span className="t-num text-[13px]">{label}</span>
    </span>
  );
}
