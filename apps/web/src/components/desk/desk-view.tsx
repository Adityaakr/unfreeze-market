"use client";

import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { fmtCompactUsd, fmtPct, fmtUsd } from "@/lib/format";
import { fmtCountdown } from "@/lib/weekend";
import { useNow } from "@/components/ui/use-now";
import { TrendLine } from "@/components/ui/trend-line";
import type { Provenance } from "@/lib/provenance";
import type { AssetExposure, DeskData, DeskRow } from "@/lib/desk/types";
import type { DeskMarket } from "@/lib/desk/market";
import { CG_ASSETS, type AssetKind } from "@/lib/cg/assets";
import { CoinGeckoAttribution, NumberDrawer, RiskBadge } from "@/components/risk";
import { Icon } from "@/components/ui/icon";
import { TabPills } from "@/components/ui/tabs";
import { Sparkline } from "@/components/ui/sparkline";
import { AssetLogo, ProtocolLogo } from "@/components/tokens/token-logo";
import { MarketsSwitch } from "./markets-switch";
import { GradeChip, ModeChip, Notice, etLabel } from "./bits";

/** The recorder writes one minute at a time; two minutes keeps the Desk current at half the requests. */
const REFRESH_MS = 120_000;
const KIND: Record<string, AssetKind> = Object.fromEntries(
  CG_ASSETS.map((a) => [a.ticker, a.kind]),
);
type Tab = "overview" | AssetKind | "kamino" | "jupiter";
type SortKey = "asset" | "oracle" | "shadow" | "gap" | "change" | "volume" | "loans";
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** Polls /api/desk in live mode while the tab is visible. Demo data never changes. */
function useDesk(initial: DeskData) {
  const [polled, setPolled] = useState<DeskData | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const data =
    polled && polled.mode === initial.mode && polled.clock.now > initial.clock.now
      ? polled
      : initial;
  useEffect(() => {
    if (initial.mode !== "live") return;
    let alive = true;
    const tick = async () => {
      // A hidden tab does not poll.
      if (document.visibilityState === "hidden") return;
      try {
        const r = await fetch("/api/desk?mode=live", { cache: "no-store" });
        if (r.ok && alive) {
          setPolled((await r.json()) as DeskData);
          setUpdatedAt(new Date());
        }
      } catch {
        /* keep the last good data */
      }
    };
    const id = setInterval(tick, REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [initial.mode]);
  return { data, updatedAt };
}

function exposureProv(
  e: AssetExposure | undefined,
  asset: string,
  asOf: string | null,
): Provenance | undefined {
  if (!e) return undefined;
  return {
    label: `${asset} loans at the shadow price`,
    formula:
      "H_now = liquidation borrow limit / borrow-factor-adjusted debt\n" +
      "H_shadow = H_now × Σ w_i (1 + gap_i),  w_i = leg value / collateral value\n" +
      "watch: 1 ≤ H_shadow < 1.15 · at risk: H_shadow < 1",
    inputs: [
      { name: "Open loans holding it", value: e.loans.toLocaleString("en-US") },
      { name: "Kamino · Jupiter Lend", value: `${e.byProtocol.kamino} · ${e.byProtocol.jupiter}` },
      { name: `${asset} posted (oracle)`, value: fmtUsd(e.collateralUsd, 0) },
      {
        name: "Debt on those loans",
        value: fmtUsd(e.debtUsd, 0),
        note: "A loan with two stocks counts under both",
      },
      { name: "Watch at shadow", value: String(e.watch) },
      { name: "At risk at shadow", value: String(e.atRisk) },
      { name: "Debt on watch + at-risk loans", value: fmtUsd(e.debtAtRiskUsd, 0) },
    ],
    sources: [
      "Unfreeze recorder /api/loans (Kamino klend obligations, Jupiter Lend vault positions)",
      "Gap per stock: shadow price from CoinGecko data vs the lending oracle",
    ],
    asOf,
    note: "Mixed-collateral loans assume one liquidation threshold across legs. Health is computed by Unfreeze.",
  };
}

/**
 * Markets: the one live picture of the real market. A calm header with one search (an asset, or
 * a wallet address to open its loans), three highlights, then every collateral stock in one
 * sortable table: frozen oracle, live shadow price, gap, 24h change, 7-day line, volume and the
 * loans it pushes toward liquidation.
 */
export function DeskView({
  initial,
  market,
  snapshot,
}: {
  initial: DeskData;
  market: DeskMarket;
  /** Snapshot note (only when a recorded snapshot was asked for). */
  snapshot?: React.ReactNode;
}) {
  const { data, updatedAt } = useDesk(initial);
  const router = useRouter();
  const reduce = useReducedMotion();
  const [tab, setTab] = useState<Tab>("overview");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "gap", dir: -1 });
  const exp = useMemo(() => data.exposure?.assets ?? {}, [data.exposure]);
  const expAsOf = data.exposure?.asOf ?? null;
  const wallet = BASE58.test(q.trim()) ? q.trim() : null;

  const filtered = useMemo(() => {
    const w = q.trim().toLowerCase();
    let rows = data.rows.filter(
      (r) =>
        wallet !== null ||
        !w ||
        r.asset.toLowerCase().includes(w) ||
        r.name.toLowerCase().includes(w),
    );
    if (tab === "kamino" || tab === "jupiter")
      rows = rows.filter((r) => r.markets.some((m) => m.protocol === tab));
    else if (tab !== "overview") rows = rows.filter((r) => KIND[r.asset] === tab);
    const val = (r: DeskRow): number | string | null => {
      const m = market.rows[r.asset];
      const e = exp[r.asset];
      switch (sort.key) {
        case "asset":
          return r.asset;
        case "oracle":
          return r.oracle;
        case "shadow":
          return r.shadow;
        case "gap":
          return r.gap === null ? null : Math.abs(r.gap);
        case "change":
          return m?.change24h ?? null;
        case "volume":
          return m?.volume24h ?? null;
        case "loans":
          return e ? e.atRisk * 1e6 + e.watch * 1e3 + e.loans / 1e3 : null;
      }
    };
    return [...rows].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      if (x === null) return 1;
      if (y === null) return -1;
      if (typeof x === "string" || typeof y === "string")
        return String(x).localeCompare(String(y)) * sort.dir;
      return (x - y) * sort.dir;
    });
  }, [data.rows, q, wallet, tab, sort, exp, market.rows]);

  const count = (pred: (r: DeskRow) => boolean) => data.rows.filter(pred).length;
  const toggle = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: -1 }));
  const openWallet = () => wallet && router.push(`/app/position?wallet=${wallet}`);

  return (
    <div className="flex flex-col gap-10">
      <header className="flex flex-col items-center pt-4 text-center md:pt-10">
        <h1 className="text-[40px] leading-[44px] font-medium tracking-title text-ink md:text-[60px] md:tracking-display md:leading-[64px]">
          Markets
        </h1>
        <p className="mt-3 text-[15px] text-muted md:text-[16px]">
          Frozen lending oracles against the live shadow price.
        </p>
        <form
          className="mt-7 w-full max-w-[620px]"
          onSubmit={(e) => {
            e.preventDefault();
            openWallet();
          }}
        >
          <label className="flex h-14 items-center gap-3 rounded-pill border border-line bg-white px-5 transition-[border-color,box-shadow] duration-150 focus-within:border-lilac focus-within:shadow-[0_0_0_4px_var(--color-lilac-3)]">
            <Icon name="search" className="size-5 shrink-0 text-muted" />
            <span className="sr-only">Search an asset or paste a wallet</span>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search a stock, or paste a wallet"
              data-testid="desk-filter"
              autoComplete="off"
              spellCheck={false}
              className="min-w-0 flex-1 bg-transparent text-[16px] text-ink outline-none placeholder:text-muted"
            />
            {wallet && (
              <button
                type="submit"
                data-testid="desk-open-wallet"
                className="t-num shrink-0 rounded-pill bg-primary px-3.5 py-1.5 text-[13px] font-medium text-white transition-[background-color,scale] duration-150 ease-out hover:bg-ink active:scale-[0.97]"
              >
                Open {wallet.slice(0, 4)}…{wallet.slice(-4)} →
              </button>
            )}
          </label>
        </form>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          <MarketsSwitch active="assets" />
          {snapshot}
        </div>
      </header>

      {data.notice && <Notice>{data.notice}</Notice>}

      <Highlights data={data} market={market} exp={exp} expAsOf={expAsOf} />

      <section aria-label="Collateral assets" className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <TabPills<Tab>
            label="Asset group"
            value={tab}
            onChange={setTab}
            items={[
              { key: "overview", label: "All", icon: "grid", count: data.rows.length },
              {
                key: "stock",
                label: "Stocks",
                icon: "stock",
                count: count((r) => KIND[r.asset] === "stock"),
              },
              {
                key: "etf",
                label: "ETFs",
                icon: "etf",
                count: count((r) => KIND[r.asset] === "etf"),
              },
              {
                key: "treasury",
                label: "Treasury cos.",
                icon: "treasury",
                count: count((r) => KIND[r.asset] === "treasury"),
              },
              {
                key: "kamino",
                label: "Kamino",
                lead: <ProtocolLogo protocol="kamino" size={16} />,
                count: count((r) => r.markets.some((m) => m.protocol === "kamino")),
              },
              {
                key: "jupiter",
                label: "Jupiter Lend",
                lead: <ProtocolLogo protocol="jupiter" size={16} />,
                count: count((r) => r.markets.some((m) => m.protocol === "jupiter")),
              },
            ]}
          />
          <div className="flex items-center gap-4">
            {data.mode === "live" && (
              <span className="t-num text-[11.5px] text-muted" suppressHydrationWarning>
                auto-refresh 60s
                {updatedAt ? ` · ${updatedAt.toISOString().slice(11, 19)} UTC` : ""}
              </span>
            )}
            <CoinGeckoAttribution />
          </div>
        </div>

        <div className="app-card overflow-hidden" data-testid="desk-group">
          {filtered.length === 0 ? (
            <div className="px-5 py-12 text-center text-[14px] text-muted">
              No stock matches “{q}”.
            </div>
          ) : (
            <>
              <div className="hidden overflow-x-auto lg:block">
                <table className="w-full text-[14px]" data-testid="desk-table">
                  <thead className="bg-surface-2 text-[12.5px] text-muted">
                    <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:font-medium">
                      <th className="w-12 pl-5! text-left">#</th>
                      <Th k="asset" sort={sort} onSort={toggle} align="left">
                        Asset
                      </Th>
                      <Th
                        k="oracle"
                        sort={sort}
                        onSort={toggle}
                        hint="Price the lending market holds"
                      >
                        Oracle
                      </Th>
                      <Th
                        k="shadow"
                        sort={sort}
                        onSort={toggle}
                        hint="Unfreeze's live price from CoinGecko perps, venues and pools"
                      >
                        Shadow price
                      </Th>
                      <Th k="gap" sort={sort} onSort={toggle} hint="Shadow / oracle − 1">
                        Gap
                      </Th>
                      <Th k="change" sort={sort} onSort={toggle} hint="Tokenized stock, CoinGecko">
                        24h
                      </Th>
                      <th className="text-right">7d</th>
                      <Th k="volume" sort={sort} onSort={toggle} hint="CoinGecko /rwas/markets">
                        Volume 24h
                      </Th>
                      <Th
                        k="loans"
                        sort={sort}
                        onSort={toggle}
                        hint="Open Kamino and Jupiter Lend loans holding it, restated at the shadow price"
                        className="pr-5!"
                      >
                        Loans at shadow
                      </Th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((r, i) => (
                      <DeskTableRow
                        key={r.asset}
                        n={i + 1}
                        r={r}
                        e={exp[r.asset]}
                        expAsOf={expAsOf}
                        m={market.rows[r.asset]}
                        delay={reduce ? null : Math.min(i, 12) * 0.025}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
              <ul className="divide-y divide-line lg:hidden" data-testid="desk-cards">
                {filtered.map((r) => (
                  <DeskCard
                    key={r.asset}
                    r={r}
                    e={exp[r.asset]}
                    expAsOf={expAsOf}
                    m={market.rows[r.asset]}
                  />
                ))}
              </ul>
            </>
          )}
        </div>
      </section>
    </div>
  );
}

function Th({
  k,
  sort,
  onSort,
  children,
  hint,
  align = "right",
  className,
}: {
  k: SortKey;
  sort: { key: SortKey; dir: 1 | -1 };
  onSort: (k: SortKey) => void;
  children: React.ReactNode;
  hint?: string;
  align?: "left" | "right";
  className?: string;
}) {
  const on = sort.key === k;
  return (
    <th
      className={cn(align === "left" ? "text-left" : "text-right", className)}
      aria-sort={on ? (sort.dir === 1 ? "ascending" : "descending") : "none"}
    >
      <button
        type="button"
        onClick={() => onSort(k)}
        title={hint}
        className={cn(
          "inline-flex items-center gap-1 whitespace-nowrap transition-colors duration-150 hover:text-ink",
          on && "text-ink",
        )}
      >
        {children}
        <Icon
          name="chevDown"
          className={cn(
            "size-3.5 transition-transform duration-150",
            on ? "opacity-100" : "opacity-35",
            on && sort.dir === 1 && "rotate-180",
          )}
        />
      </button>
    </th>
  );
}

/** Three highlights: the widest gap, the stock with most loans slipping, the next reopen. */
function Highlights({
  data,
  market,
  exp,
  expAsOf,
}: {
  data: DeskData;
  market: DeskMarket;
  exp: Record<string, AssetExposure>;
  expAsOf: string | null;
}) {
  const live = useNow(15_000);
  const now = data.mode === "demo" ? new Date(data.clock.now) : (live ?? new Date(data.clock.now));
  // Stocks that back loans: a gap on a stock nobody borrows against is not a highlight.
  const hasLoans = (a: string) => !Object.keys(exp).length || (exp[a]?.loans ?? 0) > 0;
  const rows = data.rows.filter(
    (r) => r.markets.length > 0 && r.grade !== "C" && hasLoans(r.asset),
  );
  const widest = rows.reduce<DeskRow | null>(
    (m, r) => (r.gap !== null && (m === null || Math.abs(r.gap) > Math.abs(m.gap ?? 0)) ? r : m),
    null,
  );
  const slipScore = (a: string) => {
    const e = exp[a];
    return e ? e.atRisk * 1000 + e.watch : -1;
  };
  const risky = Object.keys(exp).length
    ? data.rows.reduce<DeskRow | null>(
        (m, r) => (slipScore(r.asset) > (m ? slipScore(m.asset) : 0) ? r : m),
        null,
      )
    : null;
  const re = risky ? exp[risky.asset] : undefined;
  return (
    <div
      className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:grid md:grid-cols-3 md:gap-4 md:overflow-visible md:px-0 [&>*]:w-[82%] [&>*]:shrink-0 [&>*]:snap-start md:[&>*]:w-auto"
      data-testid="desk-highlights"
    >
      <Highlight label="Widest gap now">
        {widest ? (
          <>
            <TrendLine points={market.rows[widest.asset]?.spark ?? []} className="h-[96px]" />
            <HighlightFoot asset={widest.asset} name={widest.name}>
              <NumberDrawer provenance={widest.prov.gap} className="t-num text-[20px] text-ink">
                <Arrow v={widest.gap} /> {fmtPct(widest.gap)}
              </NumberDrawer>
            </HighlightFoot>
          </>
        ) : (
          <Empty />
        )}
      </Highlight>
      <Highlight label="Most loans slipping">
        {risky && re ? (
          <>
            <TrendLine points={market.rows[risky.asset]?.spark ?? []} className="h-[96px]" />
            <HighlightFoot asset={risky.asset} name={risky.name}>
              <NumberDrawer
                provenance={exposureProv(re, risky.asset, expAsOf)}
                className="t-num text-[20px] text-ink"
              >
                {re.atRisk + re.watch} loans
              </NumberDrawer>
            </HighlightFoot>
          </>
        ) : (
          <Empty />
        )}
      </Highlight>
      <Highlight label="Next reopen">
        <Reopen clock={data.clock} now={now} />
      </Highlight>
    </div>
  );
}

function Highlight({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-[22px] bg-surface-3/60 p-1.5">
      <div className="px-3.5 pt-2 pb-2.5 text-[13.5px] text-body">{label}</div>
      <div className="flex h-[188px] flex-col justify-between rounded-[17px] border border-line bg-white p-5">
        {children}
      </div>
    </div>
  );
}

function HighlightFoot({
  asset,
  name,
  children,
}: {
  asset: string;
  name: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <Link
        href={`/app/desk/${asset}`}
        className="flex min-w-0 items-center gap-2.5 hover:text-primary"
      >
        <AssetLogo asset={asset} size={28} />
        <span className="truncate text-[17px] font-medium text-ink" title={name}>
          {asset}
        </span>
      </Link>
      {children}
    </div>
  );
}

function Empty() {
  return <div className="grid h-full place-items-center text-[14px] text-muted">—</div>;
}

/** T1 and T2 countdowns with the freeze drawn as a track: freeze start, T1, T2. */
function Reopen({ clock, now }: { clock: DeskData["clock"]; now: Date }) {
  const start = new Date(clock.freezeStart).getTime();
  const t1 = new Date(clock.t1).getTime();
  const t2 = new Date(clock.t2).getTime();
  const t = now.getTime();
  const pct = (x: number) => `${Math.max(0, Math.min(100, ((x - start) / (t2 - start)) * 100))}%`;
  const items = [
    { key: "T1", at: clock.t1, ms: t1 - t, who: "Jupiter Lend" },
    { key: "T2", at: clock.t2, ms: t2 - t, who: "Kamino" },
  ];
  return (
    <>
      <div className="relative mt-3 h-1.5 rounded-pill bg-surface-2">
        <div
          className="absolute inset-y-0 left-0 rounded-pill bg-lilac-2"
          style={{ width: pct(t) }}
        />
        {[t1, t2].map((x, i) => (
          <div
            key={i}
            className="absolute top-1/2 h-3.5 w-[2px] -translate-y-1/2 rounded-pill bg-primary"
            style={{ left: pct(x) }}
          />
        ))}
      </div>
      <div className="grid grid-cols-2 gap-4">
        {items.map((c) => (
          <div key={c.key} data-testid={`countdown-${c.key}`} title={`${c.who} oracle reopens`}>
            <div className="text-[12.5px] text-muted">
              <span className="t-num font-medium text-primary">{c.key}</span> · {etLabel(c.at)} ET
            </div>
            <div className="t-num mt-1 text-[20px] leading-7 text-ink" suppressHydrationWarning>
              {c.ms > 0 ? fmtCountdown(c.ms) : "open"}
            </div>
            <div className="text-[12px] text-muted">{c.who}</div>
          </div>
        ))}
      </div>
    </>
  );
}

/** Up/down glyph; brand blue up, muted down: never a risk colour. */
function Arrow({ v }: { v: number | null | undefined }) {
  if (v === null || v === undefined || v === 0) return null;
  return (
    <span aria-hidden className={cn("text-[0.7em]", v > 0 ? "text-ice" : "text-muted")}>
      {v > 0 ? "▲" : "▼"}
    </span>
  );
}

function DeskTableRow({
  n,
  r,
  e,
  expAsOf,
  m,
  delay,
}: {
  n: number;
  r: DeskRow;
  e: AssetExposure | undefined;
  expAsOf: string | null;
  m: DeskMarket["rows"][string] | undefined;
  delay: number | null;
}) {
  const grey = r.grade === "C";
  return (
    <motion.tr
      data-testid="desk-row"
      data-asset={r.asset}
      initial={delay === null ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.25, ease: "easeOut", delay: delay ?? 0 }}
      className="group border-t border-line align-middle whitespace-nowrap transition-colors duration-150 hover:bg-surface-2/60 [&>td]:px-4 [&>td]:py-4"
    >
      <td className="t-num pl-5! text-[13px] text-muted">{n}</td>
      <td>
        <Link href={`/app/desk/${r.asset}`} className="flex min-w-0 items-center gap-3">
          <AssetLogo asset={r.asset} size={32} />
          <span className="min-w-0">
            <span className="flex items-center gap-2">
              <span className="text-[15px] font-medium text-ink group-hover:text-primary">
                {r.asset}
              </span>
              <Markets row={r} compact />
            </span>
            <span className="block max-w-[220px] truncate text-[12.5px] text-muted">{r.name}</span>
          </span>
        </Link>
      </td>
      <td className="text-right">
        <NumberDrawer provenance={r.prov.oracle} className="t-num text-ink">
          {fmtUsd(r.oracle)}
        </NumberDrawer>
        {r.mode !== "frozen" && r.mode !== "unknown" && (
          <div className="mt-0.5 flex justify-end">
            <ModeChip mode={r.mode} />
          </div>
        )}
      </td>
      <td className="text-right">
        <span className="inline-flex items-center gap-2">
          <NumberDrawer
            provenance={r.prov.shadow}
            className={cn("t-num font-medium", grey ? "text-grey-value" : "text-ink")}
          >
            {fmtUsd(r.shadow)}
          </NumberDrawer>
          <GradeChip grade={r.grade} />
        </span>
      </td>
      <td className="text-right">
        <NumberDrawer
          provenance={r.prov.gap}
          className={cn("t-num", grey ? "text-grey-value" : "text-ink")}
        >
          <Arrow v={grey ? null : r.gap} /> {fmtPct(r.gap)}
        </NumberDrawer>
      </td>
      <td className="t-num text-right text-body">
        {m?.change24h == null ? (
          "—"
        ) : (
          <>
            <Arrow v={m.change24h} /> {Math.abs(m.change24h).toFixed(2)}%
          </>
        )}
      </td>
      <td>
        <div className="flex justify-end">
          <Sparkline points={m?.spark ?? []} width={96} height={30} />
        </div>
      </td>
      <td className="t-num text-right text-ink">{fmtCompactUsd(m?.volume24h ?? null)}</td>
      <td className="pr-5!">
        <div className="flex items-center justify-end gap-2">
          <NumberDrawer
            provenance={exposureProv(e, r.asset, expAsOf)}
            className="t-num text-[13px] text-muted"
          >
            {e ? e.loans.toLocaleString("en-US") : "—"}
          </NumberDrawer>
          <SlipBadges e={e} muted={grey} compact />
        </div>
      </td>
    </motion.tr>
  );
}

function DeskCard({
  r,
  e,
  expAsOf,
  m,
}: {
  r: DeskRow;
  e: AssetExposure | undefined;
  expAsOf: string | null;
  m: DeskMarket["rows"][string] | undefined;
}) {
  const grey = r.grade === "C";
  return (
    <li className="flex flex-col gap-3 px-4 py-4" data-testid="desk-card" data-asset={r.asset}>
      <div className="flex items-center justify-between gap-3">
        <Link href={`/app/desk/${r.asset}`} className="flex min-w-0 items-center gap-3">
          <AssetLogo asset={r.asset} size={34} />
          <span className="min-w-0">
            <span className="block text-[15px] font-medium text-ink">{r.asset}</span>
            <span className="block truncate text-[12px] text-muted">{r.name}</span>
          </span>
        </Link>
        <Sparkline points={m?.spark ?? []} width={72} height={26} />
      </div>
      <div className="grid grid-cols-3 gap-2 text-[12px]">
        <div>
          <div className="text-muted">Oracle</div>
          <NumberDrawer provenance={r.prov.oracle} className="t-num text-[14px] text-ink">
            {fmtUsd(r.oracle)}
          </NumberDrawer>
        </div>
        <div>
          <div className="text-muted">Shadow</div>
          <NumberDrawer
            provenance={r.prov.shadow}
            className={cn("t-num text-[14px] font-medium", grey ? "text-grey-value" : "text-ink")}
          >
            {fmtUsd(r.shadow)}
          </NumberDrawer>
        </div>
        <div className="text-right">
          <div className="text-muted">Gap</div>
          <span className={cn("t-num text-[14px]", grey ? "text-grey-value" : "text-ink")}>
            <Arrow v={grey ? null : r.gap} /> {fmtPct(r.gap)}
          </span>
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 text-[12px] text-muted">
        <NumberDrawer provenance={exposureProv(e, r.asset, expAsOf)} className="t-num">
          {e ? `${e.loans.toLocaleString("en-US")} loans` : "—"}
        </NumberDrawer>
        <SlipBadges e={e} muted={grey} compact />
      </div>
    </li>
  );
}

function SlipBadges({
  e,
  muted,
  compact,
}: {
  e: AssetExposure | undefined;
  muted?: boolean;
  compact?: boolean;
}) {
  if (!e) return null;
  if (e.atRisk === 0 && e.watch === 0)
    return (
      <RiskBadge level="safe" muted={muted}>
        {compact ? "All safe" : "None slip"}
      </RiskBadge>
    );
  if (compact) {
    const title = `${e.atRisk} at risk (health < 1) · ${e.watch} watch (1 to 1.15) at the shadow price`;
    return (
      <span title={title}>
        {e.atRisk > 0 ? (
          <RiskBadge level="at-risk" muted={muted}>
            {e.atRisk} at risk
          </RiskBadge>
        ) : (
          <RiskBadge level="watch" muted={muted}>
            {e.watch} watch
          </RiskBadge>
        )}
      </span>
    );
  }
  return (
    <span className="flex gap-1">
      {e.atRisk > 0 && (
        <RiskBadge level="at-risk" muted={muted}>
          {e.atRisk} at risk
        </RiskBadge>
      )}
      {e.watch > 0 && (
        <RiskBadge level="watch" muted={muted}>
          {e.watch} watch
        </RiskBadge>
      )}
    </span>
  );
}

function Markets({ row, compact }: { row: DeskRow; compact?: boolean }) {
  if (!row.markets.length) return <span className="text-[12px] text-muted">None</span>;
  const protocols = [...new Set(row.markets.map((m) => m.protocol))];
  const head = row.markets[0]!;
  const names = row.markets.map((m) => `${m.marketName} (${m.mode})`).join("\n");
  return (
    <span className={cn("inline-flex items-center gap-2", !compact && "justify-end")} title={names}>
      {!compact && <ModeChip mode={head.mode} />}
      <span className="inline-flex items-center">
        {protocols.map((p, i) => (
          <span
            key={p}
            className="rounded-[7px] ring-2 ring-surface"
            style={{ marginLeft: i ? -5 : 0, zIndex: 2 - i }}
          >
            <ProtocolLogo protocol={p} size={18} />
          </span>
        ))}
      </span>
      {!compact && <span className="t-num text-[11.5px] text-muted">{row.markets.length}</span>}
    </span>
  );
}
