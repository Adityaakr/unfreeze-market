"use client";

import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { fmtCompactUsd, fmtNum, fmtPct, fmtTimeUtc, fmtUsd } from "@/lib/format";
import { appearSpring } from "@/lib/motion";
import type { Provenance } from "@/lib/provenance";
import type { AssetExposure, DeskData, DeskRow } from "@/lib/desk/types";
import type { DeskMarket } from "@/lib/desk/market";
import { CG_ASSETS, KIND_LABEL, type AssetKind } from "@/lib/cg/assets";
import { CoinGeckoAttribution, NumberDrawer, RiskBadge } from "@/components/risk";
import { Icon, type IconName } from "@/components/ui/icon";
import { TabPills } from "@/components/ui/tabs";
import { Sparkline, Change } from "@/components/ui/sparkline";
import { AssetLogo, ProtocolLogo } from "@/components/tokens/token-logo";
import { SectionHead } from "@/components/app/screen";
import { Checkpoints, GradeChip, ModeChip, Notice } from "./bits";

const REFRESH_MS = 60_000;
const KIND: Record<string, AssetKind> = Object.fromEntries(
  CG_ASSETS.map((a) => [a.ticker, a.kind]),
);
const KIND_ICON: Record<AssetKind, IconName> = { stock: "stock", etf: "etf", treasury: "treasury" };
const KIND_BLURB: Record<AssetKind, string> = {
  stock: "Single-company tokenized shares (xStocks)",
  etf: "Index funds: the deepest perps and pools",
  treasury: "Companies that hold BTC or SOL: shadow price leans on CoinGecko treasury data",
};

type Tab = "overview" | AssetKind | "kamino" | "jupiter";
type Sort = "gap" | "debt" | "risk" | "mcap" | "az";

/** Polls /api/desk in live mode. Demo data never changes. */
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

export function DeskView({ initial, market }: { initial: DeskData; market: DeskMarket }) {
  const { data, updatedAt } = useDesk(initial);
  const reduce = useReducedMotion();
  const [tab, setTab] = useState<Tab>("overview");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("gap");
  const exp = useMemo(() => data.exposure?.assets ?? {}, [data.exposure]);
  const expAsOf = data.exposure?.asOf ?? null;

  const collateral = data.rows.filter((r) => r.markets.length > 0);
  const frozen = collateral.filter((r) => r.markets.some((m) => m.mode === "frozen")).length;
  const gaps = collateral.map((r) => r.gap).filter((g): g is number => g !== null);
  const widest = collateral.reduce<DeskRow | null>(
    (m, r) => (r.gap !== null && (m === null || Math.abs(r.gap) > Math.abs(m.gap ?? 0)) ? r : m),
    null,
  );
  const median = gaps.length ? [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)]! : null;
  const slipping = Object.values(exp).reduce((s, e) => s + e.watch + e.atRisk, 0);
  const atRiskDebt = Object.values(exp).reduce((s, e) => s + e.debtAtRiskUsd, 0);

  const filtered = useMemo(() => {
    const w = q.trim().toLowerCase();
    let rows = data.rows.filter(
      (r) => !w || r.asset.toLowerCase().includes(w) || r.name.toLowerCase().includes(w),
    );
    if (tab === "kamino" || tab === "jupiter")
      rows = rows.filter((r) => r.markets.some((m) => m.protocol === tab));
    else if (tab !== "overview") rows = rows.filter((r) => KIND[r.asset] === tab);
    const key = (r: DeskRow): number => {
      const e = exp[r.asset];
      if (sort === "gap") return -Math.abs(r.gap ?? -1);
      if (sort === "debt") return -(e?.debtUsd ?? -1);
      if (sort === "risk") return -((e?.atRisk ?? 0) * 1000 + (e?.watch ?? 0));
      if (sort === "mcap") return -(market.rows[r.asset]?.marketCap ?? -1);
      return 0;
    };
    return [...rows].sort((a, b) =>
      sort === "az" ? a.asset.localeCompare(b.asset) : key(a) - key(b),
    );
  }, [data.rows, q, tab, sort, exp, market.rows]);

  const groups = useMemo(() => {
    if (tab === "kamino" || tab === "jupiter") {
      return [
        {
          key: tab,
          title: tab === "kamino" ? "Kamino markets" : "Jupiter Lend vaults",
          blurb: "",
          rows: filtered,
        },
      ];
    }
    return (["stock", "etf", "treasury"] as const)
      .map((k) => ({
        key: k,
        title: KIND_LABEL[k],
        blurb: KIND_BLURB[k],
        rows: filtered.filter((r) => (KIND[r.asset] ?? "stock") === k),
      }))
      .filter((g) => g.rows.length > 0);
  }, [filtered, tab]);

  const count = (pred: (r: DeskRow) => boolean) => data.rows.filter(pred).length;

  return (
    <div className="flex flex-col gap-8">
      {data.notice && <Notice>{data.notice}</Notice>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          icon="snow"
          label="On a frozen oracle"
          value={`${frozen} / ${collateral.length}`}
          sub="stocks · Kamino and Jupiter Lend"
        />
        <Kpi
          icon="chart"
          label="Median gap"
          value={median === null ? "—" : fmtPct(median)}
          sub={
            widest?.gap != null
              ? `widest ${widest.asset} ${fmtPct(widest.gap)}`
              : "shadow vs oracle"
          }
        />
        <Kpi
          icon="layers"
          label="Stock-backed loans"
          value={data.exposure ? data.exposure.loans.toLocaleString("en-US") : "—"}
          sub={
            data.exposure
              ? `${fmtCompactUsd(data.exposure.debtUsd)} debt`
              : "recorder loans unavailable"
          }
        />
        <Kpi
          icon="bell"
          label="Slip below 1.15 at shadow"
          value={data.exposure ? slipping.toLocaleString("en-US") : "—"}
          sub={data.exposure ? `${fmtCompactUsd(atRiskDebt)} of debt` : "—"}
          tone={slipping > 0 ? "watch" : undefined}
        />
      </div>

      <Checkpoints clock={data.clock} mode={data.mode} />

      <section aria-label="Collateral assets">
        <SectionHead
          title="Explore assets"
          description="Every stock that backs a loan, grouped by kind: the price the lending market holds, the shadow price from CoinGecko data, the gap and how many loans it pushes toward liquidation."
          aside={
            <div className="flex items-center gap-3">
              {data.mode === "live" && (
                <span className="t-num text-[11px] text-muted" suppressHydrationWarning>
                  auto-refresh 60s
                  {updatedAt ? ` · ${updatedAt.toISOString().slice(11, 19)} UTC` : ""}
                </span>
              )}
              <CoinGeckoAttribution />
            </div>
          }
        />
        <div className="mb-5 flex flex-col gap-3 min-[1640px]:flex-row min-[1640px]:items-center min-[1640px]:justify-between">
          <TabPills<Tab>
            label="Asset group"
            value={tab}
            onChange={setTab}
            items={[
              { key: "overview", label: "Overview", icon: "grid", count: data.rows.length },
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
          <div className="flex gap-2">
            <label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-[12px] border border-line bg-surface px-3 text-muted focus-within:border-primary/60 md:max-w-[280px]">
              <Icon name="search" className="size-4" />
              <span className="sr-only">Filter assets</span>
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Filter assets"
                data-testid="desk-filter"
                className="min-w-0 flex-1 bg-transparent text-[13.5px] text-ink outline-none placeholder:text-muted"
              />
            </label>
            <label className="relative flex h-10 items-center rounded-[12px] border border-line bg-surface pr-8 pl-3 text-[13px] text-body">
              <span className="sr-only">Sort by</span>
              <Icon name="filter" className="mr-2 size-4 text-muted" />
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as Sort)}
                data-testid="desk-sort"
                className="appearance-none bg-transparent text-ink outline-none"
              >
                <option value="gap">Widest gap</option>
                <option value="risk">Most loans slipping</option>
                <option value="debt">Most debt</option>
                <option value="mcap">Tokenized market cap</option>
                <option value="az">A–Z</option>
              </select>
              <Icon
                name="chevDown"
                className="pointer-events-none absolute right-2.5 size-4 text-muted"
              />
            </label>
          </div>
        </div>

        {filtered.length === 0 && (
          <div className="app-card px-5 py-10 text-center text-[14px] text-muted">
            No asset matches “{q}”.
          </div>
        )}

        <div className="flex flex-col gap-6" data-testid="desk-table">
          {groups.map((g, gi) => (
            <div key={g.key} className="app-card overflow-hidden" data-testid="desk-group">
              <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-[11px] border border-line bg-surface-2 text-ink">
                    {g.key === "kamino" || g.key === "jupiter" ? (
                      <ProtocolLogo protocol={g.key} size={20} />
                    ) : (
                      <Icon name={KIND_ICON[g.key as AssetKind]} className="size-[18px]" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
                      {g.title}{" "}
                      <span className="t-num ml-1 text-[12px] font-normal text-muted">
                        {g.rows.length}
                      </span>
                    </div>
                    {g.blurb && <div className="truncate text-[12px] text-muted">{g.blurb}</div>}
                  </div>
                </div>
              </div>

              {/* Desktop table */}
              <div className="hidden lg:block">
                <table className="w-full table-fixed text-[13px]">
                  <thead className="text-[11.5px] text-muted">
                    <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:font-medium">
                      <th className="w-[17%] pl-5! text-left">Asset</th>
                      <th className="w-[11%] text-right">Oracle (frozen)</th>
                      <th className="w-[13%] text-right">Shadow · band</th>
                      <th className="w-[8%] text-right">Gap</th>
                      <th className="w-[6%] text-center">Grade</th>
                      <th className="w-[12%] text-right">24h · 7d</th>
                      <th className="w-[10%] text-right">Loans · debt</th>
                      <th className="w-[11%] text-left">At shadow</th>
                      <th className="w-[12%] pr-5! text-right">Markets</th>
                    </tr>
                  </thead>
                  <tbody>
                    {g.rows.map((r, i) => (
                      <DeskTableRow
                        key={r.asset}
                        r={r}
                        e={exp[r.asset]}
                        expAsOf={expAsOf}
                        m={market.rows[r.asset]}
                        delay={reduce ? null : Math.min(gi * 4 + i, 14) * 0.025}
                      />
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Phone and tablet cards */}
              <ul className="divide-y divide-line lg:hidden" data-testid="desk-cards">
                {g.rows.map((r) => (
                  <DeskCard
                    key={r.asset}
                    r={r}
                    e={exp[r.asset]}
                    expAsOf={expAsOf}
                    m={market.rows[r.asset]}
                  />
                ))}
              </ul>
            </div>
          ))}
        </div>
        <p className="mt-3 text-[12px] text-muted">
          24h · 7d and market cap: CoinGecko tokenized-stock markets (/rwas/markets). Loans: the
          recorder&apos;s latest Kamino and Jupiter Lend snapshot
          {expAsOf ? `, ${fmtTimeUtc(expAsOf)}` : ""}, restated at each gap.
        </p>
      </section>

      <MarketPanel market={market} />
    </div>
  );
}

function DeskTableRow({
  r,
  e,
  expAsOf,
  m,
  delay,
}: {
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
      initial={delay === null ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...appearSpring, delay: delay ?? 0 }}
      className="group border-t border-line align-middle transition-colors first:border-t-0 hover:bg-surface-2/60 [&>td]:px-4 [&>td]:py-3.5"
    >
      <td className="pl-5!">
        <Link href={`/app/desk/${r.asset}`} className="flex min-w-0 items-center gap-3">
          <AssetLogo asset={r.asset} size={34} />
          <span className="min-w-0">
            <span className="block text-[14px] font-semibold tracking-[-0.01em] text-ink group-hover:text-primary-2">
              {r.asset}
            </span>
            <span className="block truncate text-[12px] text-muted">{r.name}</span>
          </span>
        </Link>
      </td>
      <td className="text-right">
        <NumberDrawer provenance={r.prov.oracle} className="t-num text-[13.5px] text-ink">
          {fmtUsd(r.oracle)}
        </NumberDrawer>
        <div className="t-num text-[11px] whitespace-nowrap text-muted">
          {r.oracleUpdatedAt
            ? `upd ${new Date(r.oracleUpdatedAt).toISOString().slice(5, 16).replace("T", " ")}`
            : "—"}
        </div>
      </td>
      <td className="text-right">
        <NumberDrawer
          provenance={r.prov.shadow}
          className={cn("t-num text-[13.5px] font-medium", grey ? "text-grey-value" : "text-ink")}
        >
          {fmtUsd(r.shadow)}
        </NumberDrawer>
        <div className="t-num truncate text-[11px] text-muted">
          {r.band ? `${fmtUsd(r.band[0])} – ${fmtUsd(r.band[1])}` : "—"}
        </div>
      </td>
      <td className="text-right">
        <GapPill gap={r.gap} grey={grey} />
      </td>
      <td className="text-center">
        <GradeChip grade={r.grade} />
      </td>
      <td>
        <div className="flex items-center justify-end gap-3">
          <Change v={m?.change24h} className="text-[12px]" />
          <Sparkline points={m?.spark ?? []} width={64} height={24} />
        </div>
      </td>
      <td className="text-right">
        <NumberDrawer
          provenance={exposureProv(e, r.asset, expAsOf)}
          className="t-num text-[13.5px] text-ink"
        >
          {e ? e.loans.toLocaleString("en-US") : "—"}
        </NumberDrawer>
        <div className="t-num text-[11px] text-muted">{e ? fmtCompactUsd(e.debtUsd) : "—"}</div>
      </td>
      <td>
        <SlipBadges e={e} muted={grey} />
      </td>
      <td className="pr-5!">
        <Markets row={r} />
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
          <AssetLogo asset={r.asset} size={36} />
          <span className="min-w-0">
            <span className="block text-[15px] font-semibold text-ink">{r.asset}</span>
            <span className="block truncate text-[12px] text-muted">{r.name}</span>
          </span>
        </Link>
        <div className="flex items-center gap-2">
          <GradeChip grade={r.grade} />
          <GapPill gap={r.gap} grey={grey} />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 rounded-[14px] bg-surface-2/60 px-3.5 py-3">
        <div>
          <div className="text-[11px] text-muted">Oracle (frozen)</div>
          <NumberDrawer provenance={r.prov.oracle} className="t-num text-[15px] text-ink">
            {fmtUsd(r.oracle)}
          </NumberDrawer>
        </div>
        <div className="text-right">
          <div className="text-[11px] text-muted">Shadow</div>
          <NumberDrawer
            provenance={r.prov.shadow}
            className={cn("t-num text-[15px] font-medium", grey ? "text-grey-value" : "text-ink")}
          >
            {fmtUsd(r.shadow)}
          </NumberDrawer>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
        <span className="flex items-center gap-2 text-muted">
          <NumberDrawer provenance={exposureProv(e, r.asset, expAsOf)} className="t-num text-ink">
            {e ? `${e.loans.toLocaleString("en-US")} loans` : "— loans"}
          </NumberDrawer>
          <SlipBadges e={e} muted={grey} compact />
        </span>
        <span className="flex items-center gap-2">
          <Change v={m?.change24h} className="text-[12px]" />
          <Markets row={r} compact />
        </span>
      </div>
    </li>
  );
}

function GapPill({ gap, grey }: { gap: number | null; grey?: boolean }) {
  return (
    <span
      title="Gap = shadow / oracle − 1"
      className={cn(
        "t-num inline-flex rounded-pill px-2 py-[3px] text-[12px] leading-4 font-medium ring-1 ring-inset",
        grey || gap === null
          ? "bg-surface-2 text-grey-value ring-line"
          : "bg-lilac-3 text-primary-2 ring-lilac-2",
      )}
    >
      {fmtPct(gap)}
    </span>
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
  if (!e) return <span className="t-num text-[12px] text-faint">—</span>;
  if (e.atRisk === 0 && e.watch === 0)
    return (
      <RiskBadge level="safe" muted={muted}>
        {compact ? "All safe" : "None slip"}
      </RiskBadge>
    );
  return (
    <span className="flex flex-wrap gap-1">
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
      <span className="t-num text-[11.5px] text-muted">{row.markets.length}</span>
    </span>
  );
}

function Kpi({
  icon,
  label,
  value,
  sub,
  tone,
}: {
  icon: IconName;
  label: string;
  value: string;
  sub: string;
  tone?: "watch";
}) {
  return (
    <div className="app-card relative overflow-hidden p-4 md:p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12.5px] text-muted">{label}</span>
        <span className="grid size-8 place-items-center rounded-[10px] border border-line bg-surface-2 text-body">
          <Icon name={icon} className="size-4" />
        </span>
      </div>
      <div
        className={cn(
          "t-num mt-2 truncate text-[24px] leading-8 font-medium md:text-[28px] md:leading-9",
          tone === "watch" ? "text-watch" : "text-ink",
        )}
        suppressHydrationWarning
      >
        {value}
      </div>
      <div className="mt-0.5 truncate text-[12px] text-muted">{sub}</div>
    </div>
  );
}

/** Tokenized-stock market from CoinGecko categories: size and 24h change of the whole sector. */
function MarketPanel({ market }: { market: DeskMarket }) {
  if (!market.categories.length) return null;
  return (
    <section aria-label="Tokenized stock market">
      <SectionHead
        title="Tokenized stock market"
        description="The sector these loans sit in, from CoinGecko categories: market cap, 24h volume and change."
        aside={<CoinGeckoAttribution />}
      />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {market.categories.map((c) => (
          <div key={c.id} className="app-card p-4">
            <div className="truncate text-[12.5px] text-muted" title={c.name}>
              {c.name}
            </div>
            <div className="t-num mt-2 text-[20px] leading-7 font-medium text-ink">
              {fmtCompactUsd(c.marketCap)}
            </div>
            <div className="mt-1 flex items-center justify-between text-[12px]">
              <span className="t-num text-muted">vol {fmtCompactUsd(c.volume24h)}</span>
              <Change v={c.change24h} />
            </div>
          </div>
        ))}
      </div>
      <p className="t-num mt-2 text-[11px] text-muted">
        CoinGecko /coins/categories · {fmtTimeUtc(market.fetchedAt)} ·{" "}
        {fmtNum(market.categories.length, 0)} categories
      </p>
    </section>
  );
}
