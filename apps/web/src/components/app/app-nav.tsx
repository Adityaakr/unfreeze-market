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

export const SCREEN_ICON: Record<ScreenHref, IconName> = {
  "/app/desk": "desk",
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

function useActive() {
  const path = usePathname();
  return (href: string) => path === href || path.startsWith(`${href}/`);
}

/** Desktop icon rail (lg+): mark, icon-over-label items, docs and home at the bottom. */
export function Rail() {
  const isActive = useActive();
  return (
    <aside className="sticky top-0 hidden h-dvh w-[84px] shrink-0 flex-col items-center gap-6 py-5 lg:flex">
      <Link
        href="/app/desk"
        aria-label="Unfreeze app home"
        className="rounded-[10px] transition-transform hover:scale-105"
      >
        <LogoMark className="size-9" />
      </Link>
      <nav aria-label="App screens" className="flex flex-col items-center gap-1.5">
        {MAIN.map((s) => {
          const active = isActive(s.href);
          return (
            <Link
              key={s.href}
              href={s.href}
              title={s.blurb}
              aria-current={active ? "page" : undefined}
              className={cn(
                "group relative flex w-[66px] flex-col items-center gap-1 rounded-[14px] py-2.5 text-[11px] leading-3 font-medium transition-colors",
                active ? "text-ink" : "text-muted hover:text-ink",
              )}
            >
              {active && (
                <motion.span
                  layoutId="rail-active"
                  className="absolute inset-0 rounded-[14px] border border-white/12 bg-white/[0.04] shadow-[inset_0_1px_0_rgb(255_255_255/0.05)]"
                  transition={{ type: "spring", stiffness: 420, damping: 38 }}
                />
              )}
              <Icon name={SCREEN_ICON[s.href as ScreenHref]} className="relative size-5" />
              <span className="relative">{s.label}</span>
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto flex flex-col items-center gap-1">
        {UTIL.map((s) => (
          <RailLink
            key={s.href}
            href={s.href}
            icon={SCREEN_ICON[s.href as ScreenHref]}
            label={s.label}
            active={isActive(s.href)}
          />
        ))}
        <RailLink href="/#how" icon="docs" label="Guide" />
      </div>
    </aside>
  );
}

function RailLink({
  href,
  icon,
  label,
  active,
}: {
  href: string;
  icon: IconName;
  label: string;
  active?: boolean;
}) {
  const ext = href.startsWith("http");
  return (
    <Link
      href={href}
      target={ext ? "_blank" : undefined}
      rel={ext ? "noreferrer" : undefined}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex w-[66px] flex-col items-center gap-1 rounded-[14px] border py-2 text-[11px] leading-3 transition-colors",
        active
          ? "border-white/12 bg-white/[0.04] text-ink"
          : "border-transparent text-muted hover:text-ink",
      )}
    >
      <Icon name={icon} className="size-5" />
      {label}
    </Link>
  );
}

/** Phone and tablet: fixed bottom tab bar with the same six screens. */
export function TabBar() {
  const isActive = useActive();
  return (
    <nav
      aria-label="App screens"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-canvas/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden"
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
                active ? "text-ink" : "text-muted",
              )}
            >
              {active && (
                <motion.span
                  layoutId="tab-active"
                  className="absolute inset-x-2 inset-y-1 rounded-[12px] border border-white/10 bg-white/[0.04]"
                  transition={{ type: "spring", stiffness: 420, damping: 38 }}
                />
              )}
              <Icon name={SCREEN_ICON[s.href as ScreenHref]} className="relative size-5" />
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
