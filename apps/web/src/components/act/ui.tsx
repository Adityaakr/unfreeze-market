"use client";

import { cn } from "@/lib/cn";
import { fmtNum } from "@/lib/format";
import { RiskBadge, healthLevel } from "@/components/risk";

/** App button classes (docs/design-system.md): primary gradient, ghost, light (white on dark). */
export const BTN_BASE =
  "inline-flex shrink-0 items-center justify-center gap-2 font-medium whitespace-nowrap transition-[background-color,color,border-color,filter] duration-200 ease-template focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-45";
export const BTN_PRIMARY = `${BTN_BASE} h-11 rounded-[13px] px-5 text-[14px] bg-[linear-gradient(135deg,#7f7bff,#5b8dff)] text-paper shadow-[0_8px_24px_-8px_rgb(110_120_255/0.6)] hover:brightness-110`;
export const BTN_GHOST = `${BTN_BASE} h-11 rounded-[13px] px-5 text-[14px] border border-line bg-surface-2 text-ink hover:bg-surface-3`;
export const BTN_LIGHT = `${BTN_BASE} h-11 rounded-[13px] px-5 text-[14px] bg-paper text-night hover:bg-frost`;

/** Label over a value, the stat block used across the Fix and Cover screens. */
export function Stat({
  label,
  sub,
  className,
  children,
}: {
  label: string;
  sub?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("min-w-0 rounded-[16px] border border-line bg-surface-2/60 p-4", className)}>
      <div className="text-[12px] text-muted">{label}</div>
      <div className="mt-1">{children}</div>
      {sub && <div className="mt-0.5 text-[11px] leading-4 text-muted">{sub}</div>}
    </div>
  );
}

/** A health figure with its risk badge (risk colours live only in RiskBadge). */
export function Health({
  value,
  muted,
  size = "md",
}: {
  value: number | null;
  muted?: boolean;
  size?: "sm" | "md";
}) {
  const lv = healthLevel(value);
  return (
    <span className="inline-flex items-center gap-2">
      <span
        className={cn(
          "t-num font-medium text-ink",
          size === "md" ? "text-[20px] leading-7" : "text-[15px] leading-5",
        )}
      >
        {fmtNum(value, 3)}
      </span>
      {lv && <RiskBadge level={lv} muted={muted} className="text-[11px]" />}
    </span>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={cn("size-4 animate-spin", className)} aria-hidden>
      <circle
        cx="8"
        cy="8"
        r="6.5"
        fill="none"
        stroke="currentColor"
        strokeOpacity=".25"
        strokeWidth="2"
      />
      <path
        d="M8 1.5a6.5 6.5 0 0 1 6.5 6.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Pill-style choice button (brand colours only). */
export function Choice({
  active,
  onClick,
  children,
  className,
  testId,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
  testId?: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-[12px] border px-3 py-1.5 text-[13px] font-medium transition-colors duration-200 ease-template",
        active
          ? "border-primary/60 bg-lilac-2 text-paper"
          : "border-line bg-surface-2 text-body hover:border-faint hover:text-ink",
        className,
      )}
    >
      {children}
    </button>
  );
}

/** Range input styled with the brand colour, with a monospace readout. */
export function Range({
  label,
  value,
  min,
  max,
  step,
  onChange,
  format,
  hint,
  testId,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  format: (v: number) => string;
  hint?: React.ReactNode;
  testId?: string;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <label className="flex flex-col gap-2">
      <span className="flex items-baseline justify-between gap-3">
        <span className="text-[13px] font-medium text-ink">{label}</span>
        <span
          className="t-num text-[18px] font-medium text-primary-2"
          data-testid={testId ? `${testId}-value` : undefined}
        >
          {format(value)}
        </span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        data-testid={testId}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-2 w-full cursor-pointer appearance-none rounded-pill [&::-moz-range-thumb]:size-5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-panel [&::-moz-range-thumb]:bg-paper [&::-webkit-slider-thumb]:size-5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-panel [&::-webkit-slider-thumb]:bg-paper [&::-webkit-slider-thumb]:shadow-[0_0_0_4px_rgb(139_147_255/0.35)]"
        style={{
          background: `linear-gradient(to right, var(--color-primary) ${pct}%, var(--color-surface-3) ${pct}%)`,
        }}
      />
      {hint && <span className="text-[11px] leading-4 text-muted">{hint}</span>}
    </label>
  );
}

export function Steps({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="flex flex-wrap items-center gap-2 text-[12px]">
      {steps.map((s, i) => (
        <li key={s} className="flex items-center gap-2">
          <span
            className={cn(
              "t-num grid size-5 place-items-center rounded-full text-[11px] font-medium",
              i < current
                ? "bg-primary text-night"
                : i === current
                  ? "bg-lilac-2 text-primary-2 ring-1 ring-primary"
                  : "bg-surface-2 text-muted",
            )}
          >
            {i < current ? "✓" : i + 1}
          </span>
          <span className={i <= current ? "text-ink" : "text-muted"}>{s}</span>
          {i < steps.length - 1 && <span className="h-px w-4 bg-line-2" aria-hidden />}
        </li>
      ))}
    </ol>
  );
}

export function shortSig(s: string) {
  return `${s.slice(0, 6)}…${s.slice(-6)}`;
}
