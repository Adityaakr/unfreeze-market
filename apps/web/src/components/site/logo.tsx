import Link from "next/link";
import { cn } from "@/lib/cn";

/**
 * Unfreeze mark: a faceted crown (the frozen price, cut like ice) closing into a smooth arc (the
 * price moving again), crossed by the freeze line, with one hand dropping from it: the moment
 * pricing resumes. Violet-to-ice tile so it reads on the light homepage and the dark app, and
 * stays legible at 16px (favicon). Keep in step with public/favicon.svg and app/icon art.
 */
export function LogoMark({ className, title }: { className?: string; title?: string }) {
  // The tile is a CSS gradient, not an SVG <linearGradient>: gradient ids shared between several
  // inline SVGs break when the first one is display:none (the rail on phones).
  return (
    <span
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      className={cn(
        "relative inline-block size-7 shrink-0 overflow-hidden rounded-[28%] bg-[linear-gradient(135deg,#6a5cff_0%,#4d7dff_55%,#5fd0ff_100%)]",
        className,
      )}
    >
      <span className="absolute inset-x-0 top-0 h-1/2 bg-[linear-gradient(180deg,rgb(255_255_255/0.28),rgb(255_255_255/0))]" />
      <svg viewBox="0 0 32 32" className="relative size-full" aria-hidden>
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
    </span>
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
