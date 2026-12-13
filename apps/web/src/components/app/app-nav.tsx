"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { cn } from "@/lib/cn";
import { Icon, type IconName } from "@/components/ui/icon";
import { LogoMark } from "@/components/site/logo";

/** One app destination: a label, an icon, and the routes that light it up in the nav. */
export interface AppDest {
  href: string;
  label: string;
  blurb: string;
  icon: IconName;
  /** Other route prefixes that belong to this destination (detail and action screens). */
  also?: string[];
}

/**
 * The app's information architecture: few destinations. Markets is the one live picture of the
 * real market (every asset and every loan); Portfolio is the connected wallet, where every action
 * is a signed transaction; Insights prove the numbers.
 */
export const NAV_GROUPS: { title: string; items: AppDest[] }[] = [
  {
    title: "Market",
    items: [
      {
        href: "/app/desk",
        label: "Markets",
        blurb: "Every stock that backs a loan: frozen oracle against the live shadow price",
        icon: "desk",
        also: ["/app/asset", "/app/position", "/app/fix", "/app/markets"],
      },
      {
        href: "/app/lender",
        label: "Lender risk",
        blurb: "Every loan in a market at the shadow price: debt at risk and shortfall",
        icon: "lender",
      },
    ],
  },
  {
    title: "Account",
    items: [
      {
        href: "/app/portfolio",
        label: "Portfolio",
        blurb: "Your loans: open, watch and fix them",
        icon: "wallet",
      },
      { href: "/app/cover", label: "Cover", blurb: "Weekend gap protection", icon: "cover" },
    ],
  },
  {
    title: "Insights",
    items: [
      {
        href: "/app/called-shot",
        label: "Called shot",
        blurb: "The reopen price, called in advance",
        icon: "spark",
      },
      {
        href: "/app/replay",
        label: "Replay",
        blurb: "Past weekends, hour by hour",
        icon: "replay",
      },
    ],
  },
];

export const NAV_UTIL: AppDest[] = [
  { href: "/app/alerts", label: "Alerts", blurb: "Get a Blink when a loan slips", icon: "bell" },
  {
    href: "/app/coingecko",
    label: "Data sources",
    blurb: "How Unfreeze uses CoinGecko",
    icon: "layers",
  },
];

/** Every destination, for the command palette and the phone tab bar. */
export const APP_SCREENS: AppDest[] = [...NAV_GROUPS.flatMap((g) => g.items), ...NAV_UTIL];

export const iconFor = (href: string): IconName =>
  APP_SCREENS.find((s) => s.href === href)?.icon ?? "grid";

function useActive() {
  const path = usePathname();
  const under = (p: string) => path === p || path.startsWith(`${p}/`);
  return (d: AppDest) => under(d.href) || (d.also ?? []).some(under);
}

/**
 * Desktop sidebar (lg+): a floating white card like the homepage header, logo and wordmark on
 * top, grouped labelled links with a sliding lilac highlight, utilities and the guide at the
 * bottom.
 */
export function Rail() {
  const isActive = useActive();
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
        </Link>
        <nav aria-label="App screens" className="mt-6 flex min-h-0 flex-1 flex-col">
          <div className="flex flex-col gap-5 overflow-y-auto">
            {NAV_GROUPS.map((g) => (
              <div key={g.title}>
                <div className="px-3 pb-1.5 text-[11.5px] font-medium tracking-[0.02em] text-muted">
                  {g.title}
                </div>
                <div className="flex flex-col gap-0.5">
                  {g.items.map((d) => (
                    <SideLink
                      key={d.href}
                      href={d.href}
                      icon={d.icon}
                      label={d.label}
                      title={d.blurb}
                      active={isActive(d)}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-auto flex flex-col gap-0.5 border-t border-line-2 pt-3">
            {NAV_UTIL.map((d) => (
              <SideLink
                key={d.href}
                href={d.href}
                icon={d.icon}
                label={d.label}
                title={d.blurb}
                active={isActive(d)}
              />
            ))}
            <SideLink href="/#how" icon="docs" label="How it works" />
          </div>
        </nav>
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

/** Phone and tablet: fixed bottom tab bar with the same destinations. */
export function TabBar() {
  const isActive = useActive();
  return (
    <nav
      aria-label="App screens"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white/90 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_-16px_rgb(55_35_160/0.18)] backdrop-blur-xl lg:hidden"
    >
      <div className="mx-auto flex max-w-[760px] overflow-x-auto [scrollbar-width:none]">
        {APP_SCREENS.map((s) => {
          const active = isActive(s);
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
              <Icon name={s.icon} className="relative size-5" />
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
