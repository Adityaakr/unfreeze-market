import { cn } from "@/lib/cn";
import type { HeroArtName } from "./hero-art";

/**
 * Screen header: a large calm title and one short line, actions on the right. No banner, no art:
 * the screen's own data carries it. `headline` is the one line; `sub` is used only when there is no
 * headline. `art` and `howHref` are accepted for older callers and ignored.
 */
export function Hero({
  title,
  headline,
  sub,
  actions,
  aside,
  children,
  icon,
}: {
  title: string;
  /** Logo or mark shown left of the title (asset pages). */
  icon?: React.ReactNode;
  headline?: React.ReactNode;
  sub?: React.ReactNode;
  art?: HeroArtName;
  /** Buttons on the right. */
  actions?: React.ReactNode;
  /** Right slot after the actions (snapshot note). */
  aside?: React.ReactNode;
  /** Content under the header (e.g. a search or wallet form). */
  children?: React.ReactNode;
  howHref?: string | null;
}) {
  const line = headline ?? sub;
  return (
    <>
      <header
        className="mb-8 flex flex-col gap-4 pt-3 md:flex-row md:items-end md:justify-between md:pt-6"
        data-testid="screen-hero"
      >
        <div className="min-w-0">
          <div className="flex items-center gap-4">
            {icon}
            <h1 className="text-[34px] leading-[40px] font-medium tracking-[-0.045em] text-balance text-ink md:text-[44px] md:leading-[48px]">
              {title}
            </h1>
          </div>
          {line && (
            <p className="mt-2 max-w-[62ch] text-[15px] leading-6 text-pretty text-muted md:text-[16px]">
              {line}
            </p>
          )}
        </div>
        {(actions || aside) && (
          <div className="flex shrink-0 flex-wrap items-center gap-3">
            {actions}
            {aside}
          </div>
        )}
      </header>
      {children && <div className="mb-8">{children}</div>}
    </>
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
          <p className="mt-1.5 max-w-[640px] text-[15px] leading-[22px] text-muted">
            {description}
          </p>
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
            <h2 className="text-[18px] leading-6 font-medium tracking-[-0.02em] text-ink">
              {title}
            </h2>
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
            className="rounded-[14px] border border-dashed border-lilac-2 bg-lilac-3/60 px-4 py-3 text-[15px] text-body"
          >
            {it}
          </li>
        ))}
      </ul>
    </ScreenPanel>
  );
}
