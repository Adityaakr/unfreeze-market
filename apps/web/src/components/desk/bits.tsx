"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { cn } from "@/lib/cn";
import { fmtPct, fmtTimeUtc } from "@/lib/format";
import { fmtCountdown } from "@/lib/weekend";
import { useNow } from "@/components/ui/use-now";
import { MockIcon } from "@/components/mocks/mock-chrome";
import type { Clock, DataMode, Grade, MarketMode, SourceMix } from "@/lib/desk/types";

export const MODE_COOKIE = "uf_mode";

function writeModeCookie(m: DataMode) {
  document.cookie = `${MODE_COOKIE}=${m}; path=/; max-age=${60 * 60 * 24 * 30}; samesite=lax`;
}

/** Live / Demo switch. Stores the choice in a cookie that every screen and API route reads. */
export function ModeToggle({ mode, takenAt }: { mode: DataMode; takenAt?: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const set = (m: DataMode) => {
    writeModeCookie(m);
    const url = new URL(window.location.href);
    url.searchParams.delete("mode");
    start(() => {
      router.replace(url.pathname + url.search);
      router.refresh();
    });
  };
  return (
    <div className="flex flex-col items-start gap-1 md:items-end">
      <div
        role="radiogroup"
        aria-label="Data mode"
        className={cn(
          "inline-flex rounded-[14px] border border-line bg-white/80 p-1 shadow-tag backdrop-blur-md",
          pending && "opacity-60",
        )}
      >
        {(["live", "demo"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mode === m}
            data-testid={`mode-${m}`}
            onClick={() => mode !== m && set(m)}
            className={cn(
              "flex items-center gap-1.5 rounded-[10px] px-3.5 py-1.5 text-[13px] font-medium transition-colors duration-200 ease-template",
              mode === m ? "bg-primary text-white shadow-btn" : "text-body hover:text-ink",
            )}
          >
            {m === "live" ? "Live" : "Demo"}
          </button>
        ))}
      </div>
      {mode === "demo" && takenAt && (
        <span className="t-num text-[11px] text-muted">
          Recorded snapshot · {fmtTimeUtc(takenAt)}
        </span>
      )}
    </div>
  );
}

function etLabel(iso: string) {
  return new Date(iso).toLocaleString("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}

/** T1 and T2 countdowns. Live mode ticks; demo mode is pinned to the snapshot time. */
export function Checkpoints({
  clock,
  mode,
  className,
  compact,
}: {
  clock: Clock;
  mode: DataMode;
  className?: string;
  compact?: boolean;
}) {
  const live = useNow(15_000);
  const now = mode === "demo" ? new Date(clock.now) : (live ?? new Date(clock.now));
  const items = [
    { key: "T1", at: clock.t1, label: "Feed resumes (overnight session)" },
    { key: "T2", at: clock.t2, label: "Regular session opens" },
  ];
  const frozenFor = Math.max(
    0,
    Math.min(now.getTime(), new Date(clock.t1).getTime()) - new Date(clock.freezeStart).getTime(),
  );
  const phaseText =
    now < new Date(clock.freezeStart)
      ? `Next freeze ${etLabel(clock.freezeStart)} ET, in ${fmtCountdown(new Date(clock.freezeStart).getTime() - now.getTime())}`
      : now < new Date(clock.t1)
        ? `Oracles frozen since ${etLabel(clock.freezeStart)} ET · ${fmtCountdown(frozenFor)}`
        : now < new Date(clock.t2)
          ? "Feed live, regular session not open yet"
          : "Markets open";
  return (
    <div
      className={cn(
        "grid gap-3",
        compact ? "grid-cols-2" : "md:grid-cols-[1.2fr_1fr_1fr]",
        className,
      )}
    >
      {!compact && (
        <div className="flex items-center gap-3 rounded-card border border-line bg-white p-4">
          <span className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-lilac-3 text-primary ring-1 ring-lilac-2">
            <MockIcon name="clock" className="size-5" />
          </span>
          <div className="min-w-0">
            <div className="text-[12px] text-muted">Weekend freeze</div>
            <div className="text-[14px] leading-5 font-medium text-ink" suppressHydrationWarning>
              {phaseText}
            </div>
          </div>
        </div>
      )}
      {items.map((c) => {
        const ms = new Date(c.at).getTime() - now.getTime();
        return (
          <div
            key={c.key}
            className="rounded-card border border-line bg-white p-4"
            data-testid={`countdown-${c.key}`}
          >
            <div className="flex items-center justify-between text-[12px] text-muted">
              <span>
                <span className="t-num font-medium text-primary">{c.key}</span> · {etLabel(c.at)} ET
              </span>
            </div>
            <div
              className="t-num mt-1 text-[22px] leading-7 font-medium text-ink"
              suppressHydrationWarning
            >
              {ms > 0 ? fmtCountdown(ms) : "passed"}
            </div>
            <div className="text-[11px] text-muted">{c.label}</div>
          </div>
        );
      })}
    </div>
  );
}

const MODE_TEXT: Record<MarketMode, string> = {
  frozen: "Frozen",
  live: "Lag mode",
  fresh: "Live",
  stale: "Stale",
  unknown: "Unknown",
};

/** Freeze or lag mode of one market's oracle. Brand colours only, never risk colours. */
export function ModeChip({ mode, className }: { mode: MarketMode; className?: string }) {
  return (
    <span
      title={
        mode === "frozen"
          ? "Oracle price unchanged for 30+ minutes inside the freeze: the whole move lands at the unfreeze"
          : mode === "live"
            ? "Oracle still updating inside the freeze: lag between oracle and shadow, no single cliff"
            : undefined
      }
      className={cn(
        "inline-flex items-center gap-1 rounded-pill px-2 py-[3px] text-[11px] leading-4 font-medium whitespace-nowrap ring-1 ring-inset",
        className,
        mode === "frozen" && "bg-ice/10 text-ice ring-ice/25",
        mode === "live" && "bg-sky/10 text-sky ring-sky/25",
        (mode === "fresh" || mode === "stale" || mode === "unknown") &&
          "bg-surface-2 text-muted ring-line",
      )}
    >
      {mode === "frozen" ? (
        <svg viewBox="0 0 12 12" className="size-3" aria-hidden>
          <path
            d="M6 1v10M1.7 3.5l8.6 5M1.7 8.5l8.6-5"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
        </svg>
      ) : null}
      {MODE_TEXT[mode]}
    </span>
  );
}

export function GradeChip({ grade }: { grade: Grade | null }) {
  if (!grade) return <span className="t-num text-muted">—</span>;
  return (
    <span
      title="Grade A: 3+ sources incl. a perp and band < 1%. B: 2+ sources, band ≤ 3%. C: otherwise (grey, never drives advice)."
      className={cn(
        "t-num inline-grid size-6 place-items-center rounded-[7px] text-[12px] font-medium ring-1 ring-inset",
        grade === "C"
          ? "bg-surface-2 text-grey-value ring-line"
          : "bg-lilac-3 text-primary-2 ring-lilac-2",
      )}
    >
      {grade}
    </span>
  );
}

const MIX_COLORS = {
  perp: "bg-primary",
  ticker: "bg-sky",
  pool: "bg-ice",
  treasury: "bg-ink-4",
} as const;
const MIX_LABEL = {
  perp: "Perps",
  ticker: "Venues",
  pool: "Solana pools",
  treasury: "Treasury model",
} as const;

/** Stacked bar of weight by source type. */
export function MixBar({
  mix,
  className,
  legend,
}: {
  mix: SourceMix | null;
  className?: string;
  legend?: boolean;
}) {
  if (!mix) return <span className="t-num text-muted">—</span>;
  const keys = (Object.keys(MIX_COLORS) as (keyof SourceMix)[]).filter((k) => mix[k] > 0);
  return (
    <div className={cn("min-w-0", className)}>
      <div className="flex h-1.5 w-full overflow-hidden rounded-pill bg-soft-2" aria-hidden>
        {keys.map((k) => (
          <span key={k} className={MIX_COLORS[k]} style={{ width: `${mix[k] * 100}%` }} />
        ))}
      </div>
      <div
        className={cn(
          "mt-1 flex flex-wrap gap-x-2 text-[11px] leading-4 text-muted",
          !legend && "sr-only md:not-sr-only",
        )}
      >
        {keys.map((k) => (
          <span key={k} className="inline-flex items-center gap-1">
            <span className={cn("h-[3px] w-2.5 rounded-pill", MIX_COLORS[k])} aria-hidden />
            {MIX_LABEL[k]} <span className="t-num">{fmtPct(mix[k], 0, false)}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

export { shortAddr } from "@/lib/desk/text";

export function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="flex items-start gap-2.5 rounded-[14px] border border-lilac-2 bg-lilac-3 px-4 py-3 text-[14px] leading-5 text-body"
      role="status"
    >
      {children}
    </div>
  );
}
