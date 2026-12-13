"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { cn } from "@/lib/cn";
import type { DemoWallet } from "@/lib/desk/types";
import { ConnectButton } from "@/components/wallet/connect-button";
import { SolanaWalletProvider } from "@/components/wallet/wallet-provider";
import { shortAddr } from "@/lib/desk/text";
import { Icon } from "@/components/ui/icon";
import { LogoStack, ProtocolLogo } from "@/components/tokens/token-logo";

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** "CRCLx + MSTRx · Kamino" → ["CRCLx", "MSTRx"] */
function tokensOf(label: string): string[] {
  return (label.split(" · ")[0] ?? "")
    .split(" + ")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Paste an address or connect a wallet, then open the Position screen for it. `hero` renders the
 * glass variant that sits inside a screen's hero banner.
 */
export function WalletEntry({
  demoWallets,
  initial = "",
  className,
  title = "See a wallet's loans at the unfreeze",
  variant = "card",
}: {
  demoWallets: DemoWallet[];
  initial?: string;
  className?: string;
  title?: string | null;
  variant?: "card" | "hero";
}) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const hero = variant === "hero";
  const go = useCallback(
    (addr: string) => {
      const a = addr.trim();
      if (!BASE58.test(a)) {
        setError("That is not a Solana address.");
        return;
      }
      setError(null);
      router.push(`/app/position?wallet=${a}`);
    },
    [router],
  );
  return (
    <SolanaWalletProvider>
      <section className={cn(hero ? "max-w-[760px]" : "app-card p-5 md:p-6", className)}>
        {title && (
          <div className={cn("mb-3 text-[15px] font-medium", hero ? "text-paper/90" : "text-ink")}>
            {title}
          </div>
        )}
        <form
          className="flex flex-col gap-2.5 md:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            go(value);
          }}
        >
          <label className="sr-only" htmlFor="wallet-input">
            Solana wallet address
          </label>
          <div
            className={cn(
              "flex h-12 min-w-0 flex-1 items-center gap-2.5 rounded-[14px] border px-3.5 transition-colors",
              hero
                ? "border-white/12 bg-[#050913]/55 backdrop-blur-md focus-within:border-white/30"
                : "border-line bg-surface-2 focus-within:border-primary/60",
            )}
          >
            <Icon
              name="wallet"
              className={cn("size-[18px]", hero ? "text-paper/55" : "text-muted")}
            />
            <input
              id="wallet-input"
              data-testid="wallet-input"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="Paste any Solana wallet address"
              spellCheck={false}
              autoComplete="off"
              className={cn(
                "t-num min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:font-sans",
                hero ? "text-paper placeholder:text-paper/45" : "text-ink placeholder:text-muted",
              )}
            />
          </div>
          <div className="flex gap-2.5">
            <button
              type="submit"
              data-testid="wallet-submit"
              className={cn(
                "inline-flex h-12 flex-1 items-center justify-center gap-1.5 rounded-[14px] px-5 text-[14px] font-medium transition-colors md:flex-none",
                hero
                  ? "bg-paper text-night hover:bg-frost"
                  : "bg-surface-3 text-ink hover:bg-surface-2",
              )}
            >
              Open <Icon name="chev" className="size-4" />
            </button>
            <ConnectButton
              onAddress={go}
              variant={hero ? "light" : "primary"}
              className={
                hero
                  ? "[&>button]:h-12 [&>button]:bg-white/10 [&>button]:text-paper [&>button]:backdrop-blur-md [&>button:hover]:bg-white/20"
                  : "[&>button]:h-12"
              }
            />
          </div>
        </form>
        {error && (
          <p className={cn("mt-2 text-[12px]", hero ? "text-paper/70" : "text-muted")}>{error}</p>
        )}
        {demoWallets.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className={cn("mr-1 text-[12px]", hero ? "text-paper/60" : "text-muted")}>
              Real wallets with stock-backed loans
            </span>
            {demoWallets.map((w) => (
              <button
                key={w.owner}
                type="button"
                data-testid="demo-wallet"
                onClick={() => go(w.owner)}
                className={cn(
                  "inline-flex h-8 items-center gap-2 rounded-pill border pr-3 pl-1 text-[12px] transition-colors",
                  hero
                    ? "border-white/12 bg-[#050913]/45 text-paper/85 backdrop-blur-md hover:border-white/30 hover:text-paper"
                    : "border-line bg-surface-2 text-body hover:border-primary/50 hover:text-ink",
                )}
                title={`${w.owner} · ${w.label}`}
              >
                <LogoStack symbols={tokensOf(w.label)} size={22} />
                <span className="font-medium">{tokensOf(w.label).join(" + ")}</span>
                <ProtocolLogo protocol={w.protocol} size={14} />
                <span className={cn("t-num", hero ? "text-paper/50" : "text-muted")}>
                  {shortAddr(w.owner)}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>
    </SolanaWalletProvider>
  );
}
