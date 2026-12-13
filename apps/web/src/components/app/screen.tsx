import Link from "next/link";
import { cn } from "@/lib/cn";
import { Icon } from "@/components/ui/icon";
import { HeroArt, type HeroArtName } from "./hero-art";

/**
 * Per-screen banner: the homepage's lavender stripe field (template hero background), placed so
 * each screen gets its own part of it, washed to white on the left where the copy sits.
 */
const TONES: Record<HeroArtName, string> = {
  desk: "100% 60%",
  position: "0% 70%",
  fix: "70% 100%",
  cover: "30% 90%",
  lender: "85% 80%",
  replay: "15% 100%",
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
      className="relative isolate mb-8 overflow-hidden rounded-[24px] border border-line bg-white px-5 pt-7 pb-7 md:px-10 md:pt-10 md:pb-10"
      data-testid="screen-hero"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-20 bg-[url(/framer/hero-bg.png)] bg-[length:140%_auto] bg-no-repeat md:bg-[length:110%_auto]"
        style={{ backgroundPosition: TONES[name] }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 bg-[linear-gradient(90deg,#ffffff_0%,rgb(255_255_255/0.94)_38%,rgb(255_255_255/0.35)_75%,rgb(255_255_255/0.1)_100%)] max-md:bg-[linear-gradient(180deg,rgb(255_255_255/0.97)_0%,rgb(255_255_255/0.88)_60%,rgb(255_255_255/0.7)_100%)]"
      />
      <HeroArt
        name={name}
        className="pointer-events-none absolute top-1/2 right-[-40px] -z-10 h-[115%] w-auto -translate-y-1/2 text-primary/45 max-md:right-[-160px] max-md:opacity-40"
      />
      <div className="flex flex-col gap-5 md:flex-row md:items-start md:justify-between">
        <div className="max-w-[660px]">
          <div className="flex items-center gap-4">
            {icon}
            <h1 className="text-[40px] leading-[44px] font-medium tracking-[-0.05em] text-balance text-ink md:text-[56px] md:leading-[60px] md:tracking-[-0.055em]">
              {title}
            </h1>
          </div>
          {headline && (
            <p className="mt-3 text-[19px] leading-7 font-medium tracking-[-0.02em] text-balance text-ink md:mt-4 md:text-[22px] md:leading-8">
              {headline}
            </p>
          )}
          {sub && (
            <p className="mt-2 max-w-[580px] text-[15px] leading-6 text-pretty text-body md:text-[16px]">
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
              className="group inline-flex items-center gap-1 text-[15px] font-medium text-ink transition-colors hover:text-primary"
            >
              See how it works{" "}
              <Icon
                name="chev"
                className="size-4 transition-transform duration-300 ease-template group-hover:translate-x-0.5"
              />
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
