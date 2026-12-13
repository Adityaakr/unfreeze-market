"use client";

import { useRouter } from "next/navigation";
import { Suspense, useCallback } from "react";
import { NetworkSwitch } from "@/components/devnet/network-switch";
import type { Net } from "@/lib/devnet/net";
import { Icon } from "@/components/ui/icon";
import { FreezeStatus } from "@/components/ui/freeze-status";
import { LogoMark } from "@/components/site/logo";
import { ConnectButton } from "@/components/wallet/connect-button";
import { SolanaWalletProvider } from "@/components/wallet/wallet-provider";
import { CommandPalette, useCommandPalette } from "./command-palette";
import Link from "next/link";

/** Top bar: centred search (⌘K palette), network switch, freeze countdown and Connect wallet. */
export function TopBar({ net = "mainnet" }: { net?: Net }) {
  const router = useRouter();
  const { open, setOpen } = useCommandPalette();
  const toPosition = useCallback((a: string) => router.push(`/app/position?wallet=${a}`), [router]);
  return (
    <header className="sticky top-0 z-30 bg-canvas/80 backdrop-blur-xl">
      <div className="flex h-[68px] items-center gap-3 px-4 md:px-6">
        <Link
          href="/app/desk"
          aria-label="Unfreeze app home"
          className="flex items-center gap-2 lg:hidden"
        >
          <LogoMark className="size-8" />
          <span className="hidden text-[17px] font-semibold tracking-[-0.03em] text-ink sm:inline">
            Unfreeze
          </span>
        </Link>
        <div className="flex flex-1 justify-center">
          <button
            type="button"
            onClick={() => setOpen(true)}
            data-testid="search-open"
            className="group flex h-11 w-full max-w-[520px] items-center gap-3 rounded-[14px] border border-line bg-surface px-3.5 text-left text-[14px] text-muted transition-colors hover:border-faint/60 hover:bg-surface-2 max-md:w-11 max-md:justify-center max-md:px-0"
            aria-label="Search assets, screens and wallets"
          >
            <Icon name="search" className="size-[18px]" />
            <span className="flex-1 truncate max-md:hidden">Search assets, loans, wallets…</span>
            <kbd className="t-num hidden rounded-[7px] border border-line bg-surface-2 px-1.5 py-0.5 text-[11px] text-body md:inline">
              ⌘K
            </kbd>
          </button>
        </div>
        <Suspense>
          <NetworkSwitch net={net} className="hidden md:inline-flex" />
        </Suspense>
        <FreezeStatus compact tone="app" className="hidden sm:inline-flex" />
        <SolanaWalletProvider>
          <ConnectButton onAddress={toPosition} variant="light" testId="topbar-connect" />
        </SolanaWalletProvider>
      </div>
      <CommandPalette open={open} onClose={() => setOpen(false)} />
    </header>
  );
}
