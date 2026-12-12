"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { cn } from "@/lib/cn";
import type { DemoWallet } from "@/lib/desk/types";
import { ConnectButton } from "@/components/wallet/connect-button";
import { SolanaWalletProvider } from "@/components/wallet/wallet-provider";
import { shortAddr } from "@/lib/desk/text";

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** Paste an address or connect a wallet, then open the Position screen for it. */
export function WalletEntry({
  demoWallets,
  initial = "",
  className,
  title = "See a wallet's loans at the unfreeze",
}: {
  demoWallets: DemoWallet[];
  initial?: string;
  className?: string;
  title?: string;
}) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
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
      <section className={cn("rounded-card border border-line bg-white p-5 md:p-6", className)}>
        <div className="mb-3 text-[15px] font-medium text-ink">{title}</div>
        <form
          className="flex flex-col gap-3 md:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            go(value);
          }}
        >
          <label className="sr-only" htmlFor="wallet-input">
            Solana wallet address
          </label>
          <input
            id="wallet-input"
            data-testid="wallet-input"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="Paste a Solana wallet address"
            spellCheck={false}
            autoComplete="off"
            className="t-num min-w-0 flex-1 rounded-btn border border-line bg-off-white px-4 py-3 text-[14px] text-ink outline-none placeholder:font-sans placeholder:text-muted focus:border-primary focus:bg-white"
          />
          <div className="flex gap-3">
            <button
              type="submit"
              data-testid="wallet-submit"
              className="flex-1 rounded-btn border border-line bg-white px-5 py-3 text-[14px] font-bold text-ink transition-colors duration-300 ease-template hover:bg-black hover:text-white md:flex-none"
            >
              Open
            </button>
            <ConnectButton onAddress={go} />
          </div>
        </form>
        {error && <p className="mt-2 text-[12px] text-muted">{error}</p>}
        {demoWallets.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-[12px] text-muted">Real wallets with stock-backed loans:</span>
            {demoWallets.map((w) => (
              <button
                key={w.owner}
                type="button"
                data-testid="demo-wallet"
                onClick={() => go(w.owner)}
                className="inline-flex items-center gap-1.5 rounded-pill border border-line bg-off-white px-3 py-1 text-[12px] text-body transition-colors hover:border-primary hover:text-primary"
                title={w.owner}
              >
                <span className="t-num">{shortAddr(w.owner)}</span>
                <span className="text-muted">{w.label}</span>
              </button>
            ))}
          </div>
        )}
      </section>
    </SolanaWalletProvider>
  );
}
