import { cn } from "@/lib/cn";

/**
 * Infinite marquee (template "ticker" effect). Children are rendered twice and the track
 * slides by 50%. `speed` is px per second, approximated through the track width estimate.
 */
export function Ticker({
  children,
  durationSec = 40,
  reverse,
  className,
  pauseOnHover = true,
}: {
  children: React.ReactNode;
  durationSec?: number;
  reverse?: boolean;
  className?: string;
  pauseOnHover?: boolean;
}) {
  return (
    <div
      className={cn(
        "group relative flex w-full overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_6%,black_94%,transparent)]",
        className,
      )}
    >
      <div
        className={cn(
          "flex w-max shrink-0",
          reverse ? "animate-ticker-reverse" : "animate-ticker",
          pauseOnHover && "group-hover:[animation-play-state:paused]",
        )}
        style={{ ["--ticker-duration" as string]: `${durationSec}s` }}
      >
        <div className="flex shrink-0">{children}</div>
        <div className="flex shrink-0" aria-hidden>
          {children}
        </div>
      </div>
    </div>
  );
}
