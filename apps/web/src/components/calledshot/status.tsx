"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { Icon } from "@/components/ui/icon";
import { useNow } from "@/components/ui/use-now";
import { cn } from "@/lib/cn";

export interface StatusTimes {
  cutoff: string;
  t1: string;
  revealAt: string;
  t2: string;
  /** Next weekend's freeze start, once this one is over. */
  nextFreeze: string;
}

export interface StatusResult {
  /** Median |forecast / print − 1| over markets that printed, fraction. */
  ours: number | null;
  /** Median |frozen / print − 1|, fraction. */
  frozen: number | null;
  printed: number;
}

/** "3h 12m", "41m 08s", "2d 4h". */
export function dur(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${pad(m)}m`;
  return `${m}m ${pad(s % 60)}s`;
}

const at = (iso: string, tz: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));

const pct = (v: number) => `${(v * 100).toFixed(2)}%`;

/**
 * The hero's status line and the four beats of the weekend. One line says where we are
 * ("Forecast locks in 3h 12m" → "Locked · sha256 3ef2…" → "Reopen in 41m" → "Result"); the strip
 * under it marks each beat with its time. The page refreshes itself when a beat passes, so the
 * server's view (locked file, prints, revealed loans) follows without a reload.
 */
export function CalledShotStatus({
  times,
  locked,
  sha,
  result,
}: {
  times: StatusTimes;
  locked: boolean;
  sha: string | null;
  result: StatusResult | null;
}) {
  const now = useNow(1000);
  const router = useRouter();
  const t = now?.getTime() ?? null;
  const ms = (iso: string) => Date.parse(iso);

  const beats = [
    { key: "lock", label: "Forecast locks", at: times.cutoff },
    { key: "t1", label: "Jupiter Lend reopens", at: times.t1 },
    { key: "reveal", label: "Loans revealed", at: times.revealAt },
    { key: "t2", label: "Kamino reopens", at: times.t2 },
  ];
  const passed = t === null ? -1 : beats.filter((b) => t >= ms(b.at)).length;

  // Refresh the server view once each time a beat passes, and every 30 s between the cut-off and
  // the moment the recorder's locked file shows up.
  const seen = useRef<number | null>(null);
  useEffect(() => {
    if (t === null) return;
    const waiting = !locked && t >= ms(times.cutoff) + 30_000 && t < ms(times.t1);
    const mark = passed * 1e9 + (waiting ? Math.floor(t / 30_000) % 1e9 : 0);
    if (seen.current !== null && seen.current !== mark) router.refresh();
    seen.current = mark;
  }, [t, passed, locked, router, times.cutoff, times.t1]);

  let line: React.ReactNode;
  let sub: React.ReactNode = null;
  const shortSha = sha ? `${sha.slice(0, 4)}…${sha.slice(-4)}` : null;
  if (t === null) {
    line = <span className="text-muted">…</span>;
  } else if (t < ms(times.cutoff)) {
    line = (
      <>
        Forecast locks in <Num>{dur(ms(times.cutoff) - t)}</Num>
      </>
    );
  } else if (!locked && t < ms(times.t1)) {
    line = "Locking the forecast…";
  } else if (t < ms(times.t1)) {
    line = (
      <>
        Reopen in <Num>{dur(ms(times.t1) - t)}</Num>
      </>
    );
    sub = shortSha && (
      <>
        Locked · sha256 <span className="t-num text-ink">{shortSha}</span>
      </>
    );
  } else if (!result || result.printed === 0) {
    line = "Reopened · waiting for the first print";
    sub = shortSha && (
      <>
        Locked · sha256 <span className="t-num text-ink">{shortSha}</span>
      </>
    );
  } else {
    line = (
      <>
        Result · our call missed by <Num>{result.ours === null ? "—" : pct(result.ours)}</Num>
      </>
    );
    sub = (
      <>
        Median over {result.printed} first print{result.printed === 1 ? "" : "s"}; the frozen price
        missed by{" "}
        <span className="t-num text-ink">{result.frozen === null ? "—" : pct(result.frozen)}</span>
        {t >= ms(times.t2) && ms(times.nextFreeze) > t && (
          <> · next freeze in {dur(ms(times.nextFreeze) - t)}</>
        )}
      </>
    );
  }

  return (
    <div className="mt-4 flex flex-col gap-5" data-testid="countdown">
      <div aria-live="polite">
        <p className="text-[22px] leading-8 font-medium tracking-[-0.02em] text-ink md:text-[26px] md:leading-9">
          {line}
        </p>
        {sub && <p className="mt-1 text-[14px] text-body">{sub}</p>}
      </div>
      <ol
        className="grid max-w-[820px] grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4"
        data-testid="beats"
      >
        {beats.map((b, k) => {
          const done = k < passed;
          const current = k === passed;
          return (
            <li key={b.key} className="flex min-w-0 items-start gap-2">
              <span
                className={cn(
                  "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full ring-1 ring-inset",
                  done
                    ? "bg-primary text-white ring-primary"
                    : current
                      ? "bg-lilac-3 ring-primary"
                      : "bg-surface ring-line",
                )}
              >
                {done && <Icon name="check" className="size-2.5" />}
              </span>
              <span className="min-w-0">
                <span
                  className={cn("block text-[13px]", done || current ? "text-ink" : "text-body")}
                >
                  {b.label}
                </span>
                <span className="t-num block text-[12px] text-muted">
                  {at(b.at, "Asia/Kolkata")} IST
                  <span className="block">{at(b.at, "America/New_York")} ET</span>
                </span>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Num({ children }: { children: React.ReactNode }) {
  return <span className="t-num tabular-nums">{children}</span>;
}
