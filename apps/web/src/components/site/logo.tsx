import Link from "next/link";
import { cn } from "@/lib/cn";

/**
 * Unfreeze mark: a 2x2 grid of three deep-indigo quarter-discs, each anchored to its outer corner
 * (the frozen markets), and one purple-to-blue circle in the fourth cell (the price that keeps
 * trading). The gaps between them form a four-pointed star. Reads from 16px (favicon) up. Keep in
 * step with public/favicon.svg and public/og.png.
 */
export function LogoMark({ className, title }: { className?: string; title?: string }) {
  // The circle's gradient is CSS, not an SVG <linearGradient>: gradient ids shared between several
  // inline SVGs break when the first one is display:none (the rail on phones).
  return (
    <span
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      className={cn("relative inline-block size-7 shrink-0 text-[#1b1446]", className)}
    >
      <svg viewBox="0 0 96 96" className="absolute inset-0 size-full" aria-hidden>
        <path d="M0 0H44A44 44 0 0 1 0 44Z" fill="currentColor" />
        <path d="M96 0V44A44 44 0 0 1 52 0Z" fill="currentColor" />
        <path d="M0 96V52A44 44 0 0 1 44 96Z" fill="currentColor" />
      </svg>
      <span className="absolute top-[56.25%] left-[56.25%] size-[41.67%] rounded-full bg-[linear-gradient(135deg,#8f72ff_0%,#3d7bff_100%)]" />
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
        "inline-flex items-center gap-2.5 text-[21px] font-semibold tracking-heading text-ink",
        className,
      )}
    >
      <LogoMark />
      <span>Unfreeze</span>
    </Link>
  );
}
