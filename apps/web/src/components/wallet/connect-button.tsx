"use client";

import { WalletReadyState } from "@solana/wallet-adapter-base";
import { useWallet } from "@solana/wallet-adapter-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { APP_BUTTON, APP_BUTTON_BASE } from "@/components/ui/button-styles";
import { cn } from "@/lib/cn";
import { appearSpring } from "@/lib/motion";
import { Icon } from "@/components/ui/icon";

/**
 * Connect a Wallet Standard wallet and hand its address to `onAddress`. Lists installed wallets;
 * with none installed it says so instead of failing.
 */
export function ConnectButton({
  onAddress,
  className,
  variant = "primary",
  compact = false,
  testId = "connect-wallet",
}: {
  onAddress: (address: string) => void;
  className?: string;
  /** primary: Color 01 (top bar, forms). light: white button (on tinted banners). */
  variant?: "light" | "primary";
  /** Hide the label on phones (top bar). */
  compact?: boolean;
  testId?: string;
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
    (w) =>
      w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable,
  );

  if (publicKey) return <WalletMenu address={publicKey.toBase58()} onDisconnect={disconnect} />;

  return (
    <div className={cn("relative", className)}>
      <button
        type="button"
        data-testid={testId}
        aria-label={compact ? "Connect wallet" : undefined}
        aria-expanded={open}
        onClick={() => {
          setError(null);
          setOpen((o) => !o);
        }}
        className={cn(
          APP_BUTTON_BASE,
          "h-11 gap-2 rounded-[14px] px-4 text-[15px]",
          APP_BUTTON[variant],
        )}
      >
        <Icon name="wallet" className="size-4" />
        <span className={compact ? "max-sm:hidden" : undefined}>
          {connecting ? "Connecting…" : "Connect wallet"}
        </span>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={appearSpring}
            className="absolute right-0 z-40 mt-2 w-[280px] rounded-[16px] border border-line bg-surface p-2 shadow-float"
            role="menu"
          >
            {installed.length === 0 ? (
              <p className="px-3 py-2 text-[13px] leading-5 text-body">
                No Solana wallet found in this browser. Install Phantom, Solflare or Backpack, or
                paste an address instead.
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
                  className="flex w-full items-center gap-3 rounded-[10px] px-3 py-2 text-left text-[14px] text-ink hover:bg-surface-2"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={w.adapter.icon} alt="" className="size-6 rounded-[6px]" />
                  {w.adapter.name}
                </button>
              ))
            )}
            {error && <p className="px-3 py-2 text-[12px] text-muted">{error}</p>}
            <p className="border-t border-line-2 px-3 pt-2 pb-1 text-[11px] leading-4 text-muted">
              Your wallet signs each action; Unfreeze never holds funds or keys.
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * The connected wallet in the top bar: address chip, then a menu with the portfolio, test funds,
 * the explorer and disconnect. The network shows as one quiet line, the way the wallet would.
 */
function WalletMenu({ address, onDisconnect }: { address: string; onDisconnect: () => void }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [funding, setFunding] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const fund = async () => {
    setFunding(true);
    setNote(null);
    try {
      const r = await fetch("/api/devnet/faucet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: address }),
      });
      await fetch("/api/cover/faucet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: address }),
      }).catch(() => undefined);
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      setNote(r.ok ? "Test USDC and stock sent to this wallet." : (j.error ?? "Could not send."));
    } catch {
      setNote("Could not reach the faucet.");
    } finally {
      setFunding(false);
    }
  };
  const item =
    "flex w-full items-center gap-3 rounded-[10px] px-3 py-2 text-left text-[14px] text-ink hover:bg-surface-2";
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid="wallet-menu"
        className="t-num inline-flex h-11 items-center gap-2 rounded-[14px] border border-line bg-white px-3.5 text-[13px] text-ink transition-[border-color,background-color] duration-200 ease-out hover:border-lilac hover:bg-lilac-3"
      >
        <Icon name="wallet" className="size-4 text-primary" />
        {address.slice(0, 4)}…{address.slice(-4)}
        <Icon name="chevDown" className="size-3.5 text-muted" />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15, ease: "easeOut" }}
            className="absolute right-0 z-40 mt-2 w-[260px] origin-top-right rounded-[16px] border border-line bg-white p-2 shadow-float"
            role="menu"
          >
            <div className="flex items-center justify-between px-3 pt-1.5 pb-2">
              <span className="t-num text-[13px] text-ink" title={address}>
                {address.slice(0, 6)}…{address.slice(-6)}
              </span>
              <span
                className="rounded-pill bg-surface-2 px-2 py-0.5 text-[11px] text-muted"
                data-testid="network-indicator"
              >
                Solana devnet
              </span>
            </div>
            <a role="menuitem" href={`/app/portfolio?wallet=${address}`} className={item}>
              <Icon name="position" className="size-4 text-muted" /> Portfolio
            </a>
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={fund}
              disabled={funding}
              data-testid="get-test-funds"
            >
              <Icon name="drop" className="size-4 text-muted" />
              {funding ? "Sending…" : "Get test funds"}
            </button>
            <a
              role="menuitem"
              href={`https://explorer.solana.com/address/${address}?cluster=devnet`}
              target="_blank"
              rel="noreferrer"
              className={item}
            >
              <Icon name="search" className="size-4 text-muted" /> View on explorer
            </a>
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={() => {
                setOpen(false);
                onDisconnect();
              }}
            >
              <Icon name="x" className="size-4 text-muted" /> Disconnect
            </button>
            {note && (
              <p className="border-t border-line-2 px-3 pt-2 pb-1 text-[12px] leading-4 text-muted">
                {note}
              </p>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
