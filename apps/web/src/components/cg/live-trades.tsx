"use client";

import { AnimatePresence, motion } from "motion/react";
import { compactUsd } from "@/lib/cg/format";
import { useEffect, useState } from "react";
import { CoinGeckoAttribution } from "@/components/risk";
import { cn } from "@/lib/cn";
import { CG_ASSETS } from "@/lib/cg/assets";
import { tokenLogo } from "@/lib/logos";
import { DASH, fmtNum, fmtUsd } from "@/lib/format";
import { Change } from "./change";
import { LiveBadge } from "./live-badge";
import { TokenLogo } from "./token-logo";
import { useSharedStream } from "./stream-context";
import { useCgStream } from "./use-cg-stream";

const BY_MINT = new Map(CG_ASSETS.map((a) => [a.mint, a]));

function ago(ms: number, now: number): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

function useNowTick(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** Live swaps of one or more collateral tokens on Solana, newest first. */
export function LiveTrades({
  assets,
  rows = 14,
  className,
}: {
  assets: string[];
  rows?: number;
  className?: string;
}) {
  const shared = useSharedStream();
  const own = useCgStream(shared ? [] : assets, 60);
  const { status, trades } = shared ?? own;
  const now = useNowTick();
  const shown = trades.slice(0, rows);
  const multi = assets.length > 1;
  return (
    <div className={className} data-testid="live-trades">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <LiveBadge status={status} />
        <CoinGeckoAttribution />
      </div>
      <div className="-mx-5 overflow-x-auto md:-mx-6">
        <table className="w-full min-w-[520px] text-[13px]">
          <thead className="text-[12px] text-muted">
            <tr className="[&>th]:px-5 [&>th]:py-2 [&>th]:text-left [&>th]:font-normal md:[&>th]:px-6">
              <th>Time</th>
              {multi && <th>Token</th>}
              <th>Side</th>
              <th className="!text-right">Price</th>
              <th className="!text-right">Size</th>
              <th className="!text-right">Value</th>
              <th>DEX</th>
            </tr>
          </thead>
          <tbody>
            <AnimatePresence initial={false}>
              {shown.map((t) => {
                const a = BY_MINT.get(t.mint);
                return (
                  <motion.tr
                    key={t.tx}
                    layout="position"
                    initial={{ opacity: 0, backgroundColor: "rgba(16,185,129,0.10)" }}
                    animate={{ opacity: 1, backgroundColor: "rgba(16,185,129,0)" }}
                    transition={{ duration: 1.2 }}
                    className="border-t border-line-2 [&>td]:px-5 [&>td]:py-2 md:[&>td]:px-6"
                  >
                    <td className="t-num whitespace-nowrap text-muted">
                      <a
                        href={`https://solscan.io/tx/${t.tx}`}
                        target="_blank"
                        rel="noreferrer"
                        className="hover:text-ink"
                      >
                        {ago(t.at, now)}
                      </a>
                    </td>
                    {multi && <td className="font-medium text-ink">{a?.symbol ?? DASH}</td>}
                    <td
                      className={cn(
                        "font-medium",
                        t.kind === "buy" ? "text-emerald-400" : "text-rose-400",
                      )}
                    >
                      {t.kind === "buy" ? "Buy" : "Sell"}
                    </td>
                    <td className="t-num text-right text-ink">
                      {fmtUsd(t.priceUsd, t.priceUsd !== null && t.priceUsd < 10 ? 4 : 2)}
                    </td>
                    <td className="t-num text-right">
                      {t.amount === null
                        ? DASH
                        : fmtNum(t.amount, t.amount < 0.01 ? 6 : t.amount < 1 ? 4 : 2)}
                    </td>
                    <td className="t-num text-right">{compactUsd(t.volumeUsd)}</td>
                    <td className="text-muted">{t.pool ? `${t.pool.slice(0, 4)}…` : DASH}</td>
                  </motion.tr>
                );
              })}
            </AnimatePresence>
            {shown.length === 0 && (
              <tr className="border-t border-line-2">
                <td colSpan={multi ? 7 : 6} className="px-5 py-6 text-center text-muted md:px-6">
                  {status === "offline" ? "Live feed unavailable." : "Waiting for trades…"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** One-line tape of the latest swaps across every collateral stock, for the Desk. */
export function LiveTape({ logos = {} }: { logos?: Record<string, string> }) {
  const { status, trades, prices } = useCgStream(
    CG_ASSETS.slice(0, 10).map((a) => a.symbol),
    24,
  );
  const now = useNowTick();
  return (
    <section
      aria-label="Live trades"
      data-testid="live-tape"
      className="flex items-center gap-4 overflow-hidden rounded-card border border-line bg-white px-4 py-2.5"
    >
      <LiveBadge status={status} className="shrink-0" />
      <div className="flex min-w-0 flex-1 items-center gap-5 overflow-x-auto text-[12px] [scrollbar-width:none]">
        <AnimatePresence initial={false}>
          {trades.slice(0, 12).map((t) => {
            const a = BY_MINT.get(t.mint);
            if (!a) return null;
            const p = prices[t.mint];
            return (
              <motion.a
                key={t.tx}
                href={`/app/asset/${a.symbol}`}
                layout
                initial={{ opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0 }}
                className="flex shrink-0 items-center gap-1.5 text-body hover:text-ink"
              >
                <TokenLogo
                  src={logos[a.symbol] ?? tokenLogo(a.symbol)?.image}
                  symbol={a.symbol}
                  size={16}
                />
                <span className="font-medium text-ink">{a.symbol}</span>
                <span className={t.kind === "buy" ? "text-emerald-400" : "text-rose-400"}>
                  {t.kind}
                </span>
                <span className="t-num">{compactUsd(t.volumeUsd)}</span>
                <span className="t-num text-muted">@ {fmtUsd(t.priceUsd)}</span>
                {p && <Change pct={p.change24h} className="text-[11px]" />}
                <span className="t-num text-muted">{ago(t.at, now)}</span>
              </motion.a>
            );
          })}
        </AnimatePresence>
      </div>
      <CoinGeckoAttribution className="hidden shrink-0 md:inline-flex" />
    </section>
  );
}
