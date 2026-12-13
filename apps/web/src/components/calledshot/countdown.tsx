"use client";

import { useNow } from "@/components/ui/use-now";

export interface Milestone {
  label: string;
  /** ISO time. */
  at: string;
}

function parts(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return d > 0 ? `${d}d ${pad(h)}h ${pad(m)}m` : `${pad(h)}:${pad(m)}:${pad(sec)}`;
}

const fmtWhen = (iso: string, tz: string, label: string) =>
  `${new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso))} ${label}`;

/**
 * Counts down to the first milestone still ahead (cut-off, reopen, next freeze). Tabular digits so
 * the numbers do not jiggle; renders a stable placeholder on the server.
 */
export function Countdown({ milestones }: { milestones: Milestone[] }) {
  const now = useNow(1000);
  const next = now ? milestones.find((m) => new Date(m.at).getTime() > now.getTime()) : null;
  const m = next ?? milestones[milestones.length - 1]!;
  return (
    <div className="flex flex-col items-start gap-0.5 md:items-end" data-testid="countdown">
      <span className="t-eyebrow">{m.label}</span>
      <span className="t-num text-[28px] leading-8 font-medium tracking-[-0.02em] text-ink tabular-nums">
        {now ? parts(new Date(m.at).getTime() - now.getTime()) : "--:--:--"}
      </span>
      <span className="t-num text-[12px] text-muted">
        {fmtWhen(m.at, "America/New_York", "ET")} · {fmtWhen(m.at, "Asia/Kolkata", "IST")}
      </span>
    </div>
  );
}
