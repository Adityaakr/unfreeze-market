import Link from "next/link";
import { cn } from "@/lib/cn";
import { Icon } from "@/components/ui/icon";
import { HeroArt, type HeroArtName } from "./hero-art";

/** Per-screen banner gradient: dark on the left, a soft colour wash behind the line-art. */
const TONES: Record<HeroArtName, string> = {
  desk: "radial-gradient(120% 140% at 100% 0%, #2f5a92 0%, #1a3157 38%, #0d1730 70%), #0d1730",
  position: "radial-gradient(120% 140% at 100% 0%, #24636b 0%, #163c47 40%, #0c1a24 72%), #0c1a24",
  fix: "radial-gradient(120% 140% at 100% 0%, #5a46a8 0%, #2f2766 40%, #131230 72%), #131230",
  cover: "radial-gradient(120% 140% at 100% 0%, #3448a0 0%, #1e2a63 40%, #0e1430 72%), #0e1430",
  lender: "radial-gradient(120% 140% at 100% 0%, #4a5f80 0%, #26344d 40%, #101826 72%), #101826",
  replay: "radial-gradient(120% 140% at 100% 0%, #6a3a86 0%, #3a2152 40%, #170f28 72%), #170f28",
};

function artFor(title: string): HeroArtName {
  const k = title.toLowerCase();
  return (k in TONES ? k : "desk") as HeroArtName;
}

/**
 * Screen hero banner: large title (h1), a one-line headline, a subline, actions, over a gradient
 * with the screen's own line-art. `art` defaults to the screen named by `title`.
 */
export function Hero({
  title,
  headline,
  sub,
  art,
  actions,
  aside,
  children,
  howHref = "/#how",
  icon,
}: {
  title: string;
  /** Logo or mark shown left of the title (asset pages). */
  icon?: React.ReactNode;
  headline?: React.ReactNode;
  sub?: React.ReactNode;
  art?: HeroArtName;
  /** Buttons under the copy. */
  actions?: React.ReactNode;
  /** Top-right slot (mode toggle). */
  aside?: React.ReactNode;
  /** Extra content inside the banner, under the actions (e.g. a wallet form). */
  children?: React.ReactNode;
  howHref?: string | null;
}) {
  const name = art ?? artFor(title);
  return (
    <section
      className="relative isolate mb-8 overflow-hidden rounded-[24px] border border-white/[0.07] px-5 pt-7 pb-7 md:px-10 md:pt-10 md:pb-10"
      style={{ background: TONES[name] }}
      data-testid="screen-hero"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 bg-[linear-gradient(90deg,rgb(4_8_18/0.55)_0%,rgb(4_8_18/0.15)_55%,transparent_100%)]"
      />
      <HeroArt
        name={name}
        className="pointer-events-none absolute top-1/2 right-[-40px] -z-10 h-[115%] w-auto -translate-y-1/2 text-white/80 max-md:right-[-160px] max-md:opacity-35"
      />
      <div className="flex flex-col gap-5 md:flex-row md:items-start md:justify-between">
        <div className="max-w-[640px]">
          <div className="flex items-center gap-4">
            {icon}
            <h1 className="text-[40px] leading-[44px] font-semibold tracking-[-0.045em] text-paper md:text-[56px] md:leading-[60px]">
              {title}
            </h1>
          </div>
          {headline && (
            <p className="mt-3 text-[18px] leading-7 font-medium tracking-[-0.015em] text-paper md:mt-4 md:text-[22px] md:leading-8">
              {headline}
            </p>
          )}
          {sub && (
            <p className="mt-2 max-w-[560px] text-[14px] leading-[22px] text-paper/65 md:text-[15px]">
              {sub}
            </p>
          )}
        </div>
        {aside && <div className="shrink-0">{aside}</div>}
      </div>
      {(actions || howHref) && (
        <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
          {actions}
          {howHref && (
            <Link
              href={howHref}
              className="inline-flex items-center gap-1 text-[14px] font-medium text-paper/80 transition-colors hover:text-paper"
            >
              See how it works <Icon name="chev" className="size-4" />
            </Link>
          )}
        </div>
      )}
      {children && <div className="mt-6">{children}</div>}
    </section>
  );
}

/** Older screens call ScreenHeader; it renders the hero with the lead as the subline. */
export function ScreenHeader({
  title,
  lead,
  actions,
  headline,
  art,
}: {
  title: string;
  lead?: string;
  actions?: React.ReactNode;
  headline?: React.ReactNode;
  art?: HeroArtName;
}) {
  return <Hero title={title} headline={headline} sub={lead} aside={actions} art={art} />;
}

/** Section title row: title, muted description, optional controls on the right. */
export function SectionHead({
  title,
  description,
  aside,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  aside?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mb-4 flex flex-col gap-3 md:flex-row md:items-end md:justify-between",
        className,
      )}
    >
      <div className="min-w-0">
        <h2 className="t-section">{title}</h2>
        {description && (
          <p className="mt-1 max-w-[640px] text-[14px] leading-[22px] text-muted">{description}</p>
        )}
      </div>
      {aside && <div className="flex shrink-0 flex-wrap items-center gap-2">{aside}</div>}
    </div>
  );
}

/** Card used for every block on a screen. */
export function ScreenPanel({
  title,
  aside,
  className,
  children,
}: {
  title?: React.ReactNode;
  aside?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn("app-card p-5 md:p-6", className)}>
      {(title || aside) && (
        <div className="mb-4 flex items-center justify-between gap-3">
          {title && (
            <h2 className="text-[16px] font-semibold tracking-[-0.01em] text-ink">{title}</h2>
          )}
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

/** Placeholder body until the screen's worker lands. Says what will be here, never fakes data. */
export function ScreenPlaceholder({ items }: { items: string[] }) {
  return (
    <ScreenPanel title="Coming in this screen">
      <ul className="grid gap-3 md:grid-cols-2">
        {items.map((it) => (
          <li
            key={it}
            className="rounded-[14px] border border-dashed border-line px-4 py-3 text-[14px] text-body"
          >
            {it}
          </li>
        ))}
      </ul>
    </ScreenPanel>
  );
}
