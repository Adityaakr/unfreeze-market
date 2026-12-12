"use client";

import { WalletReadyState } from "@solana/wallet-adapter-base";
import { useWallet } from "@solana/wallet-adapter-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { appearSpring } from "@/lib/motion";

/**
 * Connect a Wallet Standard wallet and hand its address to `onAddress`. Lists installed wallets;
 * with none installed it says so instead of failing.
 */
export function ConnectButton({
  onAddress,
  className,
}: {
  onAddress: (address: string) => void;
  className?: string;
}) {
  const { wallets, select, connect, publicKey, wallet, disconnect, connecting } = useWallet();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wanted = useRef(false);

  useEffect(() => {
    if (publicKey && wanted.current) {
      wanted.current = false;
      setOpen(false);
      onAddress(publicKey.toBase58());
    }
  }, [publicKey, onAddress]);

  useEffect(() => {
    if (wallet && wanted.current && !publicKey && !connecting) {
      connect().catch((e: unknown) => {
        wanted.current = false;
        setError(e instanceof Error ? e.message : "Wallet refused the connection");
      });
    }
  }, [wallet, publicKey, connecting, connect]);

  const installed = wallets.filter(
    (w) => w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable,
  );

  if (publicKey) {
    const a = publicKey.toBase58();
    return (
      <div className={cn("flex items-center gap-2", className)}>
        <button
          type="button"
          onClick={() => onAddress(a)}
          className="t-num rounded-btn border border-line bg-white px-4 py-3 text-[14px] text-ink transition-colors duration-300 ease-template hover:bg-black hover:text-white"
        >
          {a.slice(0, 4)}…{a.slice(-4)}
        </button>
        <button
          type="button"
          onClick={() => disconnect()}
          className="text-[12px] text-muted underline-offset-4 hover:text-ink hover:underline"
        >
          Disconnect
        </button>
      </div>
    );
  }

  return (
    <div className={cn("relative", className)}>
      <button
        type="button"
        data-testid="connect-wallet"
        onClick={() => {
          setError(null);
          setOpen((o) => !o);
        }}
        className="inline-flex items-center justify-center gap-2 rounded-btn border-[1.5px] border-btn-line bg-primary px-5 py-3 text-[14px] font-bold whitespace-nowrap text-white transition-colors duration-300 ease-template hover:bg-black"
      >
        {connecting ? "Connecting…" : "Connect wallet"}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={appearSpring}
            className="absolute right-0 z-40 mt-2 w-[260px] rounded-card border border-line bg-white p-2 shadow-float"
            role="menu"
          >
            {installed.length === 0 ? (
              <p className="px-3 py-2 text-[13px] leading-5 text-body">
                No Solana wallet found in this browser. Install Phantom, Solflare or Backpack, or paste
                an address instead.
              </p>
            ) : (
              installed.map((w) => (
                <button
                  key={w.adapter.name}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    wanted.current = true;
                    setError(null);
                    if (wallet?.adapter.name === w.adapter.name) {
                      connect().catch((e: unknown) => {
                        wanted.current = false;
                        setError(e instanceof Error ? e.message : "Wallet refused the connection");
                      });
                    } else select(w.adapter.name);
                  }}
                  className="flex w-full items-center gap-3 rounded-[10px] px-3 py-2 text-left text-[14px] text-ink hover:bg-off-white"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={w.adapter.icon} alt="" className="size-6 rounded-[6px]" />
                  {w.adapter.name}
                </button>
              ))
            )}
            {error && <p className="px-3 py-2 text-[12px] text-muted">{error}</p>}
            <p className="border-t border-line-2 px-3 pt-2 pb-1 text-[11px] leading-4 text-muted">
              Read-only: Unfreeze uses your address to read loans. Nothing is signed here.
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
