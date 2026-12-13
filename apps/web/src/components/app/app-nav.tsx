"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { cn } from "@/lib/cn";
import { Icon, type IconName } from "@/components/ui/icon";
import { LogoMark } from "@/components/site/logo";
import { APP_EXTRA_SCREENS, SCREENS } from "@/components/site/nav-links";

type ScreenHref = (typeof SCREENS)[number]["href"] | (typeof APP_EXTRA_SCREENS)[number]["href"];

/** Every app screen: the six product screens, then app-only ones (Markets, Alerts, Data). */
export const APP_SCREENS = [...SCREENS, ...APP_EXTRA_SCREENS];

type Item = (typeof APP_SCREENS)[number];
const byHref = (h: string) => APP_SCREENS.find((s) => s.href === h);
/** Rail order: Desk and Markets first (explore), then the loan flow; utilities at the bottom. */
const MAIN_HREFS = [
  "/app/desk",
  "/app/called-shot",
  "/app/markets",
  "/app/position",
  "/app/fix",
  "/app/cover",
  "/app/lender",
  "/app/replay",
];
const MAIN: Item[] = [
  ...MAIN_HREFS.map(byHref).filter((s): s is Item => !!s),
  ...APP_SCREENS.filter(
    (s) => !MAIN_HREFS.includes(s.href) && SCREENS.some((x) => x.href === s.href),
  ),
];
const UTIL: Item[] = APP_SCREENS.filter((s) => !MAIN.includes(s));

/** Icon per screen. A new screen without an entry gets the grid icon, so the nav never breaks. */
export const SCREEN_ICON: Partial<Record<ScreenHref, IconName>> = {
  "/app/desk": "desk",
  "/app/called-shot": "spark",
  "/app/position": "position",
  "/app/fix": "fix",
  "/app/cover": "cover",
  "/app/lender": "lender",
  "/app/replay": "replay",
  "/app/alerts": "bell",
  "/app/markets": "stock",
  "/app/coingecko": "layers",
  "/app/devnet": "snow",
};

export const iconFor = (href: string): IconName => SCREEN_ICON[href as ScreenHref] ?? "grid";

function useActive() {
  const path = usePathname();
  return (href: string) => path === href || path.startsWith(`${href}/`);
}

/** Sidebar groups: explore, the loan flow, market-wide risk. Utilities sit at the bottom. */
const GROUPS: { title: string; hrefs: string[] }[] = [
  { title: "Explore", hrefs: ["/app/desk", "/app/called-shot", "/app/markets"] },
  { title: "Your loan", hrefs: ["/app/position", "/app/fix", "/app/cover"] },
  { title: "Market risk", hrefs: ["/app/lender", "/app/replay"] },
];

/**
 * Desktop sidebar (lg+): a floating white card like the homepage header, logo and wordmark on
 * top, grouped labelled links with a sliding lilac highlight, utilities and the guide at the
 * bottom.
 */
export function Rail() {
  const isActive = useActive();
  const grouped = new Set(GROUPS.flatMap((g) => g.hrefs));
  const extra = MAIN.filter((s) => !grouped.has(s.href));
  return (
    <aside className="sticky top-0 hidden h-dvh w-[244px] shrink-0 p-3 pr-0 lg:block">
      <div className="flex h-full flex-col rounded-[20px] border border-line bg-white px-3 pt-4 pb-3">
        <Link
          href="/app/desk"
          aria-label="Unfreeze app home"
          className="flex items-center gap-2.5 rounded-[12px] px-2 py-1 text-[20px] font-medium tracking-[-0.035em] text-ink"
        >
          <LogoMark className="size-8" />
          Unfreeze
          <span className="t-num ml-auto rounded-[7px] border border-line px-1.5 py-0.5 text-[10.5px] font-normal tracking-normal text-muted">
            app
          </span>
        </Link>
        <nav aria-label="App screens" className="mt-6 flex flex-col gap-5 overflow-y-auto">
          {GROUPS.map((g, gi) => {
            const items = g.hrefs.map(byHref).filter((s): s is Item => !!s);
            if (gi === GROUPS.length - 1) items.push(...extra);
            return (
              <div key={g.title}>
                <div className="px-3 pb-1.5 text-[11.5px] font-medium tracking-[0.02em] text-muted">
                  {g.title}
                </div>
                <div className="flex flex-col gap-0.5">
                  {items.map((s) => (
                    <SideLink
                      key={s.href}
                      href={s.href}
                      icon={iconFor(s.href)}
                      label={s.label}
                      title={s.blurb}
                      active={isActive(s.href)}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </nav>
        <div className="mt-auto flex flex-col gap-0.5 border-t border-line-2 pt-3">
          {UTIL.map((s) => (
            <SideLink
              key={s.href}
              href={s.href}
              icon={iconFor(s.href)}
              label={s.label}
              title={s.blurb}
              active={isActive(s.href)}
            />
          ))}
          <SideLink href="/#how" icon="docs" label="How it works" />
        </div>
      </div>
    </aside>
  );
}

function SideLink({
  href,
  icon,
  label,
  title,
  active,
}: {
  href: string;
  icon: IconName;
  label: string;
  title?: string;
  active?: boolean;
}) {
  return (
    <Link
      href={href}
      title={title}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group relative flex h-10 items-center gap-3 rounded-[12px] px-3 text-[15px] leading-5 font-medium transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink/70",
        active ? "text-primary" : "text-body hover:bg-surface-2 hover:text-ink",
      )}
    >
      {active && (
        <motion.span
          layoutId="rail-active"
          className="absolute inset-0 rounded-[12px] bg-lilac-3 ring-1 ring-lilac-2 ring-inset"
          transition={{ type: "spring", stiffness: 420, damping: 38 }}
        />
      )}
      <Icon
        name={icon}
        className={cn(
          "relative size-[18px] transition-colors",
          active ? "text-primary" : "text-muted group-hover:text-ink",
        )}
      />
      <span className="relative">{label}</span>
    </Link>
  );
}

/** Phone and tablet: fixed bottom tab bar with the same six screens. */
export function TabBar() {
  const isActive = useActive();
  return (
    <nav
      aria-label="App screens"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white/90 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_-16px_rgb(55_35_160/0.18)] backdrop-blur-xl lg:hidden"
    >
      <div className="mx-auto flex max-w-[760px] overflow-x-auto [scrollbar-width:none]">
        {[...MAIN, ...UTIL].map((s) => {
          const active = isActive(s.href);
          return (
            <Link
              key={s.href}
              href={s.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex min-w-[68px] flex-1 flex-col items-center gap-1 py-2.5 text-[10.5px] leading-3 font-medium",
                active ? "text-primary" : "text-muted",
              )}
            >
              {active && (
                <motion.span
                  layoutId="tab-active"
                  className="absolute inset-x-2 inset-y-1 rounded-[12px] bg-lilac-3 ring-1 ring-lilac-2 ring-inset"
                  transition={{ type: "spring", stiffness: 420, damping: 38 }}
                />
              )}
              <Icon name={iconFor(s.href)} className="relative size-5" />
              <span className="relative">{s.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

/** Kept for callers of the old API. */
export function AppNav({ orientation }: { orientation: "vertical" | "horizontal" }) {
  return orientation === "vertical" ? <Rail /> : <TabBar />;
}
