import { cn } from "@/lib/cn";
import type { StreamStatus } from "./use-cg-stream";

const LABEL: Record<StreamStatus, string> = {
  connecting: "Connecting",
  ws: "Live · CoinGecko WebSocket",
  rest: "Live · CoinGecko REST, 15 s",
  offline: "Offline",
};

/** Says where live numbers come from right now. */
export function LiveBadge({ status, className }: { status: StreamStatus; className?: string }) {
  return (
    <span
      data-testid="live-badge"
      data-status={status}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-pill border px-2.5 py-1 text-[11px] font-medium",
        status === "ws" || status === "rest"
          ? "border-emerald-400/25 bg-emerald-400/[0.06] text-emerald-300"
          : "border-line-2 text-muted",
        className,
      )}
    >
      <svg
        viewBox="0 0 16 16"
        className="size-3"
        aria-hidden
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      >
        <path
          d="M5.2 10.8a4 4 0 0 1 0-5.6M10.8 5.2a4 4 0 0 1 0 5.6"
          className={status === "ws" || status === "rest" ? "motion-safe:animate-pulse" : undefined}
        />
        <path d="M3 13a7 7 0 0 1 0-10M13 3a7 7 0 0 1 0 10" opacity="0.55" />
        <circle cx="8" cy="8" r="1.1" fill="currentColor" stroke="none" />
      </svg>
      {LABEL[status]}
    </span>
  );
}
