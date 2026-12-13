import Link from "next/link";
import { cn } from "@/lib/cn";

/**
 * Unfreeze mark: a faceted crown (the frozen price, cut like ice) closing into a smooth arc (the
 * price moving again), crossed by the freeze line, with one hand dropping from it: the moment
 * pricing resumes. Violet-to-ice tile so it reads on the light homepage and the dark app, and
 * stays legible at 16px (favicon). Keep in step with public/favicon.svg and app/icon art.
 */
export function LogoMark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={cn("size-7 shrink-0", className)}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <defs>
        <linearGradient id="uf-mark-tile" x1="3" y1="2" x2="29" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#6a5cff" />
          <stop offset="0.55" stopColor="#4d7dff" />
          <stop offset="1" stopColor="#5fd0ff" />
        </linearGradient>
        <linearGradient id="uf-mark-sheen" x1="16" y1="0" x2="16" y2="18" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fff" stopOpacity=".28" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#uf-mark-tile)" />
      <rect width="32" height="16" rx="9" fill="url(#uf-mark-sheen)" />
      <path
        d="M8.5 16.5V12.2L12.2 8.5h7.6l3.7 3.7v4.3a7.5 7.5 0 0 1-15 0Z"
        fill="none"
        stroke="#fff"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path d="M8.5 16.5h15" stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity=".7" />
      <path d="M16 16.5v4.6" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

/** Mark + wordmark. The wordmark uses text-ink, so it follows the light or dark theme. */
export function Logo({ className, href = "/" }: { className?: string; href?: string }) {
  return (
    <Link
      href={href}
      aria-label="Unfreeze home"
      className={cn(
        "inline-flex items-center gap-2.5 text-[21px] font-semibold tracking-[-0.035em] text-ink",
        className,
      )}
    >
      <LogoMark />
      <span>Unfreeze</span>
    </Link>
  );
}
