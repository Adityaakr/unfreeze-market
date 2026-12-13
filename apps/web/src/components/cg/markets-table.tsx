"use client";

import Link from "next/link";
import { compactUsd } from "@/lib/cg/format";
import { useMemo, useState } from "react";
import { CoinGeckoAttribution } from "@/components/risk";
import { Icon, type IconName } from "@/components/ui/icon";
import { TabPills } from "@/components/ui/tabs";
import { cn } from "@/lib/cn";
import type { CgMarketRow } from "@/lib/cg/types";
import { DASH, fmtPct, fmtUsd } from "@/lib/format";
import { Change } from "./change";
import { Sparkline } from "./sparkline";
import { TokenLogo } from "./token-logo";

type Tab = "all" | "stock" | "etf" | "treasury";
const GROUPS: { key: Exclude<Tab, "all">; title: string; icon: IconName; note: string }[] = [
  { key: "stock", title: "Stocks", icon: "stock", note: "xStocks single names used as collateral" },
  { key: "etf", title: "ETFs", icon: "etf", note: "Index funds: SPY and QQQ" },
  {
    key: "treasury",
    title: "Treasury companies",
    icon: "treasury",
    note: "Shadow price follows the coin they hold over the weekend",
  },
];

export interface MarketsRow extends CgMarketRow {
  gap: number | null;
  oracle: number | null;
}

/**
 * The 13 collateral stocks, grouped like the lending markets list them. Price, changes, market cap,
 * volume and sparkline are CoinGecko /rwas/markets; the oracle gap is Unfreeze's shadow vs oracle.
 */
export function MarketsTable({ rows }: { rows: MarketsRow[] }) {
  const [tab, setTab] = useState<Tab>("all");
  const [q, setQ] = useState("");
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows.filter(
      (r) =>
        !s ||
        r.symbol.toLowerCase().includes(s) ||
        r.name.toLowerCase().includes(s) ||
        r.ticker.toLowerCase().includes(s),
    );
  }, [rows, q]);
  const groups = GROUPS.filter((g) => tab === "all" || g.key === tab);
  const count = (k: Exclude<Tab, "all">) => rows.filter((r) => r.kind === k).length;

  return (
    <div className="flex flex-col gap-5" data-testid="markets">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <TabPills<Tab>
          testIdPrefix="markets-tab"
          items={[
            { key: "all", label: "Overview", icon: "grid", count: rows.length },
            { key: "stock", label: "Stocks", icon: "stock", count: count("stock") },
            { key: "etf", label: "ETFs", icon: "etf", count: count("etf") },
            { key: "treasury", label: "Treasury", icon: "treasury", count: count("treasury") },
          ]}
          value={tab}
          onChange={setTab}
          label="Asset groups"
        />
        <label className="flex h-10 items-center gap-2 rounded-[12px] border border-line bg-surface px-3 text-[13px] md:w-[260px]">
          <Icon name="search" className="size-4 text-muted" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search stocks"
            aria-label="Search stocks"
            className="min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-faint"
          />
        </label>
      </div>
      {groups.map((g) => {
        const list = filtered.filter((r) => r.kind === g.key);
        if (list.length === 0) return null;
        return (
          <section key={g.key} className="app-card overflow-hidden" aria-label={g.title}>
            <div className="flex items-center justify-between gap-3 px-5 pt-5 pb-3 md:px-6">
              <div className="flex items-center gap-2.5">
                <span className="grid size-8 place-items-center rounded-[10px] bg-surface-2 text-primary-2">
                  <Icon name={g.icon} className="size-4" />
                </span>
                <div>
                  <h3 className="text-[15px] font-semibold text-ink">{g.title}</h3>
                  <p className="text-[12px] text-muted">{g.note}</p>
                </div>
              </div>
              <CoinGeckoAttribution className="hidden md:inline-flex" />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-[13px]">
                <thead className="text-[12px] text-muted">
                  <tr className="[&>th]:px-5 [&>th]:py-2.5 [&>th]:text-left [&>th]:font-normal md:[&>th]:px-6">
                    <th>Asset</th>
                    <th className="!text-right">Tokenized price</th>
                    <th className="!text-right">24h</th>
                    <th className="!text-right">7d</th>
                    <th className="!text-right">Market cap</th>
                    <th className="!text-right">Volume 24h</th>
                    <th className="!text-right">Oracle gap</th>
                    <th className="!text-right">Last 7 days</th>
                    <th className="w-8" />
                  </tr>
                </thead>
                <tbody>
                  {list.map((r) => (
                    <tr
                      key={r.rwaId}
                      data-asset={r.symbol}
                      className="group border-t border-line-2 transition-colors hover:bg-surface-2 [&>td]:px-5 [&>td]:py-3 md:[&>td]:px-6"
                    >
                      <td>
                        <Link href={`/app/asset/${r.symbol}`} className="flex items-center gap-3">
                          <TokenLogo src={r.image} symbol={r.symbol} size={32} />
                          <span className="flex min-w-0 flex-col">
                            <span className="font-semibold text-ink">{r.symbol}</span>
                            <span className="truncate text-[12px] text-muted">{r.name}</span>
                          </span>
                        </Link>
                      </td>
                      <td className="t-num text-right text-ink">{fmtUsd(r.price)}</td>
                      <td className="text-right">
                        <Change pct={r.change24h} />
                      </td>
                      <td className="text-right">
                        <Change pct={r.change7d} />
                      </td>
                      <td className="t-num text-right">{compactUsd(r.marketCap)}</td>
                      <td className="t-num text-right">{compactUsd(r.volume24h)}</td>
                      <td
                        className={cn(
                          "t-num text-right",
                          r.gap === null ? "text-muted" : "text-ink",
                        )}
                      >
                        {r.gap === null ? DASH : fmtPct(r.gap)}
                      </td>
                      <td className="text-right">
                        <Sparkline
                          values={r.sparkline}
                          width={112}
                          height={32}
                          className="ml-auto"
                        />
                      </td>
                      <td>
                        <Link
                          href={`/app/asset/${r.symbol}`}
                          aria-label={`Open ${r.symbol}`}
                          className="text-muted group-hover:text-ink"
                        >
                          <Icon name="chev" className="size-4" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
      <p className="text-[12px] text-muted">
        Tokenized price, changes, market cap, volume and sparkline: CoinGecko /rwas/markets
        (aggregate over every wrapper). Oracle gap: Unfreeze&apos;s shadow price against the lending
        oracle, our calculation.
      </p>
    </div>
  );
}
