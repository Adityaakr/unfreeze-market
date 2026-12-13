"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { cn } from "@/lib/cn";
import { MockIcon } from "@/components/mocks/mock-chrome";
import { APP_EXTRA_SCREENS, SCREENS } from "@/components/site/nav-links";

const ICON = {
  "/app/desk": "desk",
  "/app/position": "position",
  "/app/fix": "fix",
  "/app/cover": "cover",
  "/app/lender": "lender",
  "/app/replay": "replay",
  "/app/alerts": "bell",
} as const;

/** Sidebar on lg+, horizontal scrolling tab bar below it. Same items, same order. */
export function AppNav({ orientation }: { orientation: "vertical" | "horizontal" }) {
  const path = usePathname();
  const vertical = orientation === "vertical";
  return (
    <nav
      aria-label="App screens"
      className={cn(vertical ? "flex flex-col gap-1" : "flex gap-1 overflow-x-auto")}
    >
      {[...SCREENS, ...APP_EXTRA_SCREENS].map((s) => {
        const active = path === s.href || path.startsWith(`${s.href}/`);
        return (
          <Link
            key={s.href}
            href={s.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative flex shrink-0 items-center gap-3 rounded-[12px] px-3 py-2.5 text-[15px] transition-colors",
              active ? "text-primary" : "text-body hover:text-ink",
            )}
          >
            {active && (
              <motion.span
                layoutId={`app-nav-${orientation}`}
                className="absolute inset-0 rounded-[12px] bg-lilac-3 ring-1 ring-lilac-2"
                transition={{ type: "spring", stiffness: 400, damping: 40 }}
              />
            )}
            <MockIcon name={ICON[s.href]} className="relative" />
            <span className="relative flex flex-col">
              <span className="font-medium">{s.label}</span>
              {vertical && <span className="text-[12px] leading-4 text-muted">{s.blurb}</span>}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
