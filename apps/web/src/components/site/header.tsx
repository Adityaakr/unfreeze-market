"use client";

import Link from "next/link";
import { AnimatePresence, motion, useMotionValueEvent, useScroll } from "motion/react";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { appearSpring } from "@/lib/motion";
import { Button } from "@/components/ui/button";
import { Logo } from "./logo";
import { NAV } from "./nav-links";

/** Template header: logo left, links centred, primary CTA right; floats over the hero. */
export function SiteHeader() {
  const { scrollY } = useScroll();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  useMotionValueEvent(scrollY, "change", (v) => setScrolled(v > 24));

  return (
    <header className="fixed inset-x-0 top-0 z-40 px-5 pt-3 md:px-[30px] md:pt-4">
      <div
        className={cn(
          "mx-auto flex max-w-[1280px] items-center justify-between rounded-[20px] py-2 pr-2 pl-3 transition-all duration-300 ease-template md:pl-[10px]",
          scrolled || open ? "bg-white/80 shadow-tag backdrop-blur-md" : "bg-transparent",
        )}
      >
        <Logo />
        <nav className="hidden items-center gap-8 lg:flex" aria-label="Main">
          {NAV.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="text-[17px] leading-6 text-ink transition-colors hover:text-primary"
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <span className="hidden md:block">
            <Button href="/app/desk" size="md">
              Launch app
            </Button>
          </span>
          <button
            type="button"
            className="grid size-11 place-items-center rounded-[14px] border border-line bg-white lg:hidden"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden>
              {open ? (
                <path
                  d="M5 5l10 10M15 5 5 15"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              ) : (
                <path
                  d="M3 6h14M3 10h14M3 14h14"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              )}
            </svg>
          </button>
        </div>
      </div>
      <AnimatePresence>
        {open && (
          <motion.nav
            aria-label="Mobile"
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={appearSpring}
            className="mx-auto mt-2 flex max-w-[1280px] flex-col gap-1 rounded-[20px] border border-line bg-white p-3 shadow-panel lg:hidden"
          >
            {NAV.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                onClick={() => setOpen(false)}
                className="rounded-[12px] px-3 py-3 text-[17px] text-ink hover:bg-off-white"
              >
                {l.label}
              </Link>
            ))}
            <Button href="/app/desk" className="mt-2 w-full">
              Launch app
            </Button>
          </motion.nav>
        )}
      </AnimatePresence>
    </header>
  );
}
