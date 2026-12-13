"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { Icon } from "@/components/ui/icon";
import { FreezeStatus } from "@/components/ui/freeze-status";
import { LogoMark } from "@/components/site/logo";
import { ConnectButton } from "@/components/wallet/connect-button";
import { CommandPalette, useCommandPalette } from "./command-palette";
import Link from "next/link";

/** Top bar: search (⌘K palette), freeze countdown and the wallet (connect, or its menu). */
export function TopBar() {
  const router = useRouter();
  const { open, setOpen } = useCommandPalette();
  const toPortfolio = useCallback(
    (a: string) => router.push(`/app/portfolio?wallet=${a}`),
    [router],
  );
  return (
    <header className="sticky top-0 z-30 bg-canvas/80 backdrop-blur-xl">
      <div className="mx-auto flex h-[72px] w-full max-w-[1320px] items-center gap-3 px-4 md:px-8">
        <Link
          href="/app/desk"
          aria-label="Unfreeze app home"
          className="flex items-center gap-2 lg:hidden"
        >
          <LogoMark className="size-8" />
          <span className="hidden text-[19px] font-medium tracking-[-0.035em] text-ink sm:inline">
            Unfreeze
          </span>
        </Link>
        <div className="flex flex-1 justify-end md:justify-start">
          <button
            type="button"
            onClick={() => setOpen(true)}
            data-testid="search-open"
            className="group flex h-11 w-full max-w-[460px] items-center gap-3 rounded-[14px] border border-line bg-white px-3.5 text-left text-[15px] text-muted shadow-[0_1px_2px_rgb(12_12_12/0.03)] transition-[border-color,box-shadow] duration-300 ease-template hover:border-lilac hover:shadow-card max-md:w-11 max-md:justify-center max-md:px-0"
            aria-label="Search assets, screens and wallets"
          >
            <Icon name="search" className="size-[18px]" />
            <span className="flex-1 truncate max-md:hidden">Search assets, loans, wallets…</span>
            <kbd className="t-num hidden rounded-[7px] border border-line bg-surface-2 px-1.5 py-0.5 text-[11px] text-muted md:inline">
              ⌘K
            </kbd>
          </button>
        </div>
        <span className="hidden sm:contents">
          <FreezeStatus compact tone="app" />
        </span>
        <ConnectButton onAddress={toPortfolio} compact testId="topbar-connect" />
      </div>
      <CommandPalette open={open} onClose={() => setOpen(false)} />
    </header>
  );
}
