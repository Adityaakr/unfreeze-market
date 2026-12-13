"use client";

import { motion, useReducedMotion } from "motion/react";
import { usePathname, useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { cn } from "@/lib/cn";
import { DASH, fmtCompactUsd, fmtNum, fmtPct, fmtTimeUtc, fmtUsd } from "@/lib/format";
import { appearSpring } from "@/lib/motion";
import { shortAddr } from "@/lib/desk/text";
import { positionDistanceProv, positionHealthProv } from "@/lib/lender/provenance";
import type { LenderData, LenderPosition, ScenarioView } from "@/lib/lender/types";
import { CoinGeckoAttribution, NumberDrawer, RiskBadge, healthLevel } from "@/components/risk";
import { SectionHead } from "@/components/app/screen";
import { Checkpoints, GradeChip, Notice } from "@/components/desk/bits";
import { AppButton } from "@/components/ui/app-button";
import { Icon, type IconName } from "@/components/ui/icon";
import { TabPills } from "@/components/ui/tabs";
import { AssetLogo, LogoStack, ProtocolLogo, TokenLogo } from "@/components/tokens/token-logo";
import { ReportPanel } from "./report-panel";

const LEVEL_TEXT = { safe: "Safe", watch: "Watch", "at-risk": "At risk" } as const;

function GroupHead({
  icon,
  title,
  count,
  blurb,
  aside,
}: {
  icon: IconName;
  title: string;
  count?: number | string;
  blurb?: React.ReactNode;
  aside?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 border-b border-line px-5 py-4 md:flex-row md:items-center md:justify-between">
      <div className="flex items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-[11px] border border-line bg-surface-2 text-ink">
          <Icon name={icon} className="size-[18px]" />
        </span>
        <div className="min-w-0">
          <div className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
            {title}
            {count !== undefined && (
              <span className="t-num ml-2 text-[12px] font-normal text-muted">{count}</span>
            )}
          </div>
          {blurb && <div className="text-[12px] text-muted">{blurb}</div>}
        </div>
      </div>
      {aside}
    </div>
  );
}

function Kpi({
  label,
  value,
  sub,
  prov,
  icon,
  testId,
  tone,
}: {
  label: string;
  value: string;
  sub?: React.ReactNode;
  prov?: Parameters<typeof NumberDrawer>[0]["provenance"];
  icon: IconName;
  testId: string;
  tone?: "watch" | null;
}) {
  return (
    <div className="app-card flex flex-col gap-2 p-5" data-testid={testId}>
      <div className="flex items-center justify-between text-[12.5px] text-muted">
        <span>{label}</span>
        <span className="grid size-8 place-items-center rounded-[10px] border border-line bg-surface-2 text-body">
          <Icon name={icon} className="size-4" />
        </span>
      </div>
      <NumberDrawer
        provenance={prov}
        className={cn(
          "t-num w-fit text-left text-[26px] leading-8 font-medium tracking-[-0.02em]",
          tone === "watch" ? "text-watch" : "text-ink",
        )}
      >
        {value}
      </NumberDrawer>
      {sub && <div className="text-[12.5px] leading-5 text-muted">{sub}</div>}
    </div>
  );
}

export function LenderView({ data }: { data: LenderData }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();
  const reduce = useReducedMotion();
  const pick = (key: string) =>
    start(() => router.push(`${pathname}?market=${encodeURIComponent(key)}`, { scroll: false }));

  return (
    <div className={cn("flex flex-col gap-8", pending && "opacity-70 transition-opacity")}>
      {data.notice && <Notice>{data.notice}</Notice>}

      <section>
        <SectionHead
          title="Market"
          description={
            <>
              Every open stock-backed loan in the market, restated at the shadow price. Loans as of{" "}
              <span className="t-num">{fmtTimeUtc(data.loansAsOf)}</span>
              {data.mode === "demo" ? " (recorded snapshot)" : ""}.
            </>
          }
          aside={<CoinGeckoAttribution />}
        />
        <TabPills
          label="Lending market"
          items={data.markets.map((m) => ({
            key: m.key,
            label: m.label,
            count: m.loans,
            lead:
              m.protocol === "all" ? (
                <Icon name="grid" className="size-4" />
              ) : (
                <ProtocolLogo protocol={m.protocol} size={16} />
              ),
          }))}
          value={data.market.key}
          onChange={pick}
        />
      </section>

      <motion.div
        key={data.market.key}
        initial={reduce ? false : { opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={appearSpring}
        className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
      >
        <Kpi
          testId="kpi-debt"
          icon="lender"
          label="Total debt"
          value={fmtCompactUsd(data.totals.debtUsd)}
          prov={data.totals.prov.debt}
          sub={
            <>
              <span className="t-num">{data.totals.loans.toLocaleString("en-US")}</span> loans ·{" "}
              <span className="t-num">{fmtCompactUsd(data.totals.collateralUsd)}</span> collateral
              at the frozen price
            </>
          }
        />
        <Kpi
          testId="kpi-at-risk"
          icon="drop"
          label="Debt at risk (band low)"
          value={fmtCompactUsd(data.debtAtRisk.debtUsd)}
          prov={data.debtAtRisk.prov}
          sub={
            <>
              <span className="t-num">{data.debtAtRisk.count}</span> loans with health under 1 ·{" "}
              <span className="t-num">{fmtPct(data.debtAtRisk.share, 2, false)}</span> of debt
            </>
          }
        />
        <Kpi
          testId="kpi-watch"
          icon="bell"
          label="Watch list (1 to 1.15)"
          value={fmtCompactUsd(data.watch.debtUsd)}
          prov={data.watch.prov}
          tone={data.watch.count > 0 ? "watch" : null}
          sub={
            <>
              <span className="t-num">{data.watch.count}</span> loans slipping at the shadow price
            </>
          }
        />
        <Kpi
          testId="kpi-concentration"
          icon="layers"
          label="Top-5 borrowers"
          value={fmtPct(data.concentration.share, 1, false)}
          prov={data.concentration.prov}
          sub={
            <>
              of market debt ·{" "}
              <span className="t-num">{data.totals.owners.toLocaleString("en-US")}</span> borrowers
            </>
          }
        />
      </motion.div>

      <Checkpoints clock={data.clock} mode={data.mode} />

      <Scenarios scenarios={data.scenarios} />

      <AssetsTable data={data} />

      <div className="grid gap-6 xl:grid-cols-[1.25fr_1fr]">
        <StalePanel data={data} />
        <LimitsPanel data={data} />
      </div>

      <Positions data={data} />

      <ReportPanel data={data} />
    </div>
  );
}

function Scenarios({ scenarios }: { scenarios: ScenarioView[] }) {
  const [sel, setSel] = useState(1);
  const s = scenarios[sel] ?? scenarios[0];
  const max = Math.max(1, ...scenarios.map((x) => x.liquidatableDebtUsd));
  if (!s) return null;
  return (
    <section data-testid="scenarios">
      <SectionHead
        title="Shortfall by scenario"
        description="All stocks gap by the same amount; loans under health 1 are liquidated into pool depth."
      />
      <div className="grid gap-3 md:grid-cols-3">
        {scenarios.map((x, i) => (
          <div
            key={x.gap}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setSel(i)}
            onClick={() => setSel(i)}
            data-testid={`scenario-${Math.round(x.gap * 100)}`}
            aria-pressed={i === sel}
            className={cn(
              "app-card flex cursor-pointer flex-col gap-3 p-5 text-left transition-colors",
              i === sel ? "border-primary/60 ring-1 ring-primary/40" : "hover:bg-surface-2/60",
            )}
          >
            <div className="flex items-center justify-between">
              <span className="t-num text-[22px] font-medium tracking-[-0.02em] text-ink">
                {fmtPct(x.gap, 0)}
              </span>
              <span className="text-[12px] text-muted">gap at T1 / T2</span>
            </div>
            <dl className="grid grid-cols-3 gap-2 text-[12px]">
              <div>
                <dt className="text-muted">Liquidatable</dt>
                <dd onClick={(e) => e.stopPropagation()}>
                  <NumberDrawer
                    provenance={x.prov.liquidatable}
                    className="t-num text-[15px] text-ink"
                  >
                    {fmtCompactUsd(x.liquidatableDebtUsd)}
                  </NumberDrawer>
                </dd>
                <dd className="t-num text-faint">{x.liquidatableCount} loans</dd>
              </div>
              <div>
                <dt className="text-muted">Shortfall</dt>
                <dd onClick={(e) => e.stopPropagation()}>
                  <NumberDrawer
                    provenance={x.prov.shortfall}
                    className="t-num text-[15px] text-ink"
                  >
                    {fmtCompactUsd(x.shortfallUsd)}
                  </NumberDrawer>
                </dd>
              </div>
              <div>
                <dt className="text-muted">Depth cover</dt>
                <dd onClick={(e) => e.stopPropagation()}>
                  <NumberDrawer
                    provenance={x.prov.depthCover}
                    className="t-num text-[15px] text-ink"
                  >
                    {x.depthCover === null ? DASH : `${fmtNum(x.depthCover, 1)}×`}
                  </NumberDrawer>
                </dd>
              </div>
            </dl>
            <div className="h-1.5 w-full overflow-hidden rounded-pill bg-surface-3" aria-hidden>
              <motion.span
                className="block h-full rounded-pill bg-primary"
                initial={{ width: 0 }}
                animate={{ width: `${(x.liquidatableDebtUsd / max) * 100}%` }}
                transition={{ type: "spring", stiffness: 120, damping: 24 }}
              />
            </div>
          </div>
        ))}
      </div>
      <div className="app-card mt-3 overflow-hidden" data-testid="scenario-assets">
        <GroupHead
          icon="chart"
          title={`What would be sold at ${fmtPct(s.gap, 0)}`}
          count={s.assets.length}
          blurb="Per stock: collateral of liquidatable loans, depth within 2% and the price concession it implies"
        />
        {s.assets.length === 0 ? (
          <p className="px-5 py-5 text-[14px] text-body">
            No loan in this market falls under health 1 at {fmtPct(s.gap, 0)}: nothing is sold.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-[13px]">
              <thead className="text-[11.5px] text-muted">
                <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:font-medium">
                  <th className="pl-5! text-left">Stock</th>
                  <th className="text-right">To sell</th>
                  <th className="text-right">Depth within 2%</th>
                  <th className="text-right">Depth cover</th>
                  <th className="pr-5! text-right">Concession</th>
                </tr>
              </thead>
              <tbody>
                {[...s.assets]
                  .sort((a, b) => b.sellUsd - a.sellUsd)
                  .map((a) => (
                    <tr key={a.asset} className="border-t border-line [&>td]:px-4 [&>td]:py-3">
                      <td className="pl-5!">
                        <span className="flex items-center gap-2.5">
                          <AssetLogo asset={a.asset} size={26} />
                          <span className="font-semibold text-ink">{a.asset}</span>
                        </span>
                      </td>
                      <td className="t-num text-right text-ink">{fmtCompactUsd(a.sellUsd)}</td>
                      <td className="t-num text-right text-body">
                        {fmtCompactUsd(a.depth2pctUsd)}
                      </td>
                      <td className="t-num text-right text-ink">
                        {a.depthCover === null ? DASH : `${fmtNum(a.depthCover, 1)}×`}
                      </td>
                      <td className="t-num pr-5! text-right text-ink">
                        {fmtPct(a.concession, 2, false)}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

function AssetsTable({ data }: { data: LenderData }) {
  return (
    <section data-testid="lender-assets">
      <SectionHead
        title="Collateral stocks"
        description="Oracle, shadow, gap and pool depth per stock."
      />
      <div className="app-card overflow-hidden">
        <GroupHead
          icon="stock"
          title="Stocks in this market"
          count={data.assets.length}
          blurb="Gap and band from the Desk; grade C renders grey and is not counted as risk"
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[940px] text-[13px]">
            <thead className="text-[11.5px] text-muted">
              <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:font-medium">
                <th className="pl-5! text-left">Stock</th>
                <th className="text-right">Oracle</th>
                <th className="text-right">Shadow</th>
                <th className="text-right">Gap</th>
                <th className="text-center">Grade</th>
                <th className="text-right">Safe LTV</th>
                <th className="text-right">Loans</th>
                <th className="text-right">Debt</th>
                <th className="text-right">Collateral</th>
                <th className="text-right">Depth 2%</th>
                <th className="pr-5! text-right">Cover</th>
              </tr>
            </thead>
            <tbody>
              {data.assets.map((a) => (
                <tr
                  key={a.asset}
                  className="border-t border-line transition-colors hover:bg-surface-2/60 [&>td]:px-4 [&>td]:py-3"
                >
                  <td className="pl-5!">
                    <a href={`/app/desk/${a.asset}`} className="flex items-center gap-3">
                      <AssetLogo asset={a.asset} size={30} />
                      <span className="min-w-0">
                        <span className="block text-[14px] font-semibold text-ink">{a.asset}</span>
                        <span className="block truncate text-[12px] text-muted">{a.name}</span>
                      </span>
                    </a>
                  </td>
                  <td className="t-num text-right text-body">{fmtUsd(a.oracle)}</td>
                  <td
                    className={cn(
                      "t-num text-right",
                      a.grade === "C" ? "text-grey-value" : "text-ink",
                    )}
                  >
                    {fmtUsd(a.shadow)}
                    <div className="text-[11px] text-faint">low {fmtUsd(a.bandLow)}</div>
                  </td>
                  <td className="text-right">
                    <NumberDrawer
                      provenance={a.prov.gap}
                      className={cn(
                        "t-num",
                        a.grade === "C"
                          ? "text-grey-value"
                          : a.gap !== null && a.gap >= 0
                            ? "text-ice"
                            : "text-body",
                      )}
                    >
                      {fmtPct(a.gap, 2)}
                    </NumberDrawer>
                  </td>
                  <td className="text-center">
                    <GradeChip grade={a.grade} />
                  </td>
                  <td className="text-right" data-testid="safe-ltv-cell">
                    <NumberDrawer
                      provenance={a.prov.safeLtv}
                      className={cn("t-num", a.safeLtv === null ? "text-grey-value" : "text-ink")}
                    >
                      {a.safeLtv === null ? DASH : fmtPct(a.safeLtv, 1, false)}
                    </NumberDrawer>
                    {a.maxLtv !== null && (
                      <div className="t-num text-[11px] text-faint">
                        max {fmtPct(a.maxLtv, 0, false)}
                      </div>
                    )}
                  </td>
                  <td className="t-num text-right text-body">{a.loans}</td>
                  <td className="t-num text-right text-ink">{fmtCompactUsd(a.debtUsd)}</td>
                  <td className="t-num text-right text-body">{fmtCompactUsd(a.collateralUsd)}</td>
                  <td className="text-right">
                    <NumberDrawer provenance={a.prov.depth} className="t-num text-body">
                      {fmtCompactUsd(a.depth2pctUsd)}
                    </NumberDrawer>
                  </td>
                  <td className="t-num pr-5! text-right text-ink">
                    {a.depthCover === null ? DASH : `${fmtNum(a.depthCover, 1)}×`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

function StalePanel({ data }: { data: LenderData }) {
  const s = data.stale;
  return (
    <section className="app-card overflow-hidden" data-testid="stale-borrowing">
      <GroupHead
        icon="snow"
        title="Stale-price borrowing"
        count={s.wallets}
        blurb="Debt and capacity that pass only at the frozen price, by wallet"
      />
      <div className="grid grid-cols-2 gap-4 border-b border-line px-5 py-4">
        <div>
          <div className="text-[12px] text-muted">Drawn past the shadow limit</div>
          <NumberDrawer provenance={s.prov.over} className="t-num text-[20px] text-ink">
            {fmtUsd(s.overUsd, 0)}
          </NumberDrawer>
        </div>
        <div>
          <div className="text-[12px] text-muted">Capacity open only at the frozen price</div>
          <NumberDrawer provenance={s.prov.open} className="t-num text-[20px] text-ink">
            {fmtUsd(s.openUsd, 0)}
          </NumberDrawer>
        </div>
      </div>
      {s.byWallet.length === 0 ? (
        <p className="px-5 py-5 text-[14px] leading-[22px] text-body" data-testid="stale-empty">
          None now: every shadow price sits at or above its frozen oracle.
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {s.byWallet.slice(0, 8).map((w) => (
            <li
              key={w.wallet}
              className="flex items-center justify-between gap-3 px-5 py-3 text-[13px]"
            >
              <a
                href={
                  w.wallet.startsWith("jup:")
                    ? `/api/lender/open?loan=${w.wallet}`
                    : `/app/position?wallet=${w.wallet}`
                }
                className="t-num text-ink hover:text-primary-2"
                title={w.wallet}
              >
                {w.wallet.startsWith("jup:") ? w.wallet : shortAddr(w.wallet)}
              </a>
              <span className="t-num text-muted">
                {w.loans} loan{w.loans === 1 ? "" : "s"}
              </span>
              <span className="t-num text-ink">{fmtUsd(w.overUsd, 0)} drawn</span>
              <span className="t-num text-body">{fmtUsd(w.openUsd, 0)} open</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function LimitsPanel({ data }: { data: LenderData }) {
  return (
    <section className="app-card overflow-hidden" data-testid="limits">
      <GroupHead
        icon="filter"
        title="Suggested temporary limits"
        count={data.limits.length}
        blurb="Formula outputs for curators until T2; grade C prices suggest nothing"
      />
      {data.limits.length === 0 ? (
        <p className="px-5 py-5 text-[14px] leading-[22px] text-body" data-testid="limits-empty">
          None: no band low sits more than 1% under its frozen price.
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {data.limits.map((l) => (
            <li
              key={`${l.asset}-${l.kind}`}
              className="flex gap-3 px-5 py-3.5 text-[13.5px] leading-[21px]"
            >
              {l.asset === "*" ? (
                <span className="grid size-[26px] shrink-0 place-items-center rounded-full border border-line bg-surface-2 text-body">
                  <Icon name="snow" className="size-3.5" />
                </span>
              ) : (
                <AssetLogo asset={l.asset} size={26} />
              )}
              <span className="text-body">
                <NumberDrawer provenance={l.prov} className="text-left text-body">
                  {l.text}
                </NumberDrawer>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

type PosFilter = "all" | "at-risk" | "watch" | "stale";

function Positions({ data }: { data: LenderData }) {
  const [filter, setFilter] = useState<PosFilter>("all");
  const [shown, setShown] = useState(25);
  const rows = useMemo(() => {
    return data.positions.filter((p) => {
      if (filter === "all") return true;
      if (filter === "stale") return p.staleOverUsd > 0 || p.staleOpenUsd > 0;
      const lv = healthLevel(p.health.shadow);
      return !p.lowConfidence && lv === filter;
    });
  }, [data.positions, filter]);
  const count = (f: PosFilter) =>
    data.positions.filter((p) =>
      f === "all"
        ? true
        : f === "stale"
          ? p.staleOverUsd > 0 || p.staleOpenUsd > 0
          : !p.lowConfidence && healthLevel(p.health.shadow) === f,
    ).length;
  const asOf = data.loansAsOf;
  return (
    <section data-testid="lender-positions">
      <SectionHead
        title="Positions ranked by health at shadow"
        description={
          <>
            Lowest first. Open any loan in Position for its ladder, odds and fixes. Showing the{" "}
            <span className="t-num">{data.positions.length}</span> lowest of{" "}
            <span className="t-num">{data.positionsTotal.toLocaleString("en-US")}</span>; the CSV
            export has every loan.
          </>
        }
      />
      <TabPills
        label="Filter positions"
        className="mb-3"
        value={filter}
        onChange={(k) => {
          setFilter(k);
          setShown(25);
        }}
        items={[
          { key: "all", label: "All", icon: "layers", count: count("all") },
          { key: "at-risk", label: "At risk", icon: "drop", count: count("at-risk") },
          { key: "watch", label: "Watch", icon: "bell", count: count("watch") },
          { key: "stale", label: "Stale borrowing", icon: "snow", count: count("stale") },
        ]}
      />
      <div className="app-card overflow-hidden">
        {rows.length === 0 ? (
          <p className="px-5 py-6 text-[14px] text-body" data-testid="positions-empty">
            No loan in this view.
          </p>
        ) : (
          <>
            <div className="hidden lg:block">
              <table className="w-full text-[13px]">
                <thead className="text-[11.5px] text-muted">
                  <tr className="[&>th]:px-3 [&>th]:py-3 [&>th]:font-medium">
                    <th className="pl-5! text-left">#</th>
                    <th className="text-left">Loan</th>
                    <th className="text-left">Borrower</th>
                    <th className="text-right">Debt</th>
                    <th className="text-right">Collateral</th>
                    <th className="text-right">Health now</th>
                    <th className="text-left">At shadow</th>
                    <th className="text-right">Band low</th>
                    <th className="text-right">To liquidation</th>
                    <th className="text-right">Liq. price</th>
                    <th className="pr-5! text-right" />
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, shown).map((p, i) => (
                    <PositionRow
                      key={p.id}
                      p={p}
                      rank={data.positions.indexOf(p) + 1}
                      asOf={asOf}
                      i={i}
                    />
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-line lg:hidden">
              {rows.slice(0, shown).map((p) => (
                <PositionCard key={p.id} p={p} rank={data.positions.indexOf(p) + 1} asOf={asOf} />
              ))}
            </ul>
          </>
        )}
        {rows.length > shown && (
          <div className="border-t border-line px-5 py-3">
            <AppButton size="sm" variant="outline" onClick={() => setShown((n) => n + 50)}>
              Show {Math.min(50, rows.length - shown)} more
            </AppButton>
          </div>
        )}
      </div>
    </section>
  );
}

function borrowerLabel(p: LenderPosition) {
  return p.owner ? shortAddr(p.owner) : `NFT ${p.id.split(":").slice(1).join(" #")}`;
}

function PositionRow({
  p,
  rank,
  asOf,
  i,
}: {
  p: LenderPosition;
  rank: number;
  asOf: string | null;
  i: number;
}) {
  const level = healthLevel(p.health.shadow);
  return (
    <tr
      data-testid="lender-row"
      className="border-t border-line align-middle transition-colors hover:bg-surface-2/60 [&>td]:px-3 [&>td]:py-3"
      style={{ animationDelay: `${Math.min(i, 12) * 18}ms` }}
    >
      <td className="t-num pl-5! text-muted">{rank}</td>
      <td>
        <div className="flex items-center gap-2.5">
          <LogoStack symbols={p.assets} size={28} />
          <div className="min-w-0">
            <div className="text-[13.5px] font-semibold text-ink">{p.assets.join(" + ")}</div>
            <div className="flex items-center gap-1.5 text-[11.5px] text-muted">
              <ProtocolLogo protocol={p.protocol} size={13} />
              <span className="max-w-[180px] truncate">{p.marketName}</span>
            </div>
          </div>
        </div>
      </td>
      <td className="t-num text-body" title={p.owner ?? p.id}>
        {borrowerLabel(p)}
      </td>
      <td className="text-right">
        <span className="inline-flex items-center justify-end gap-1.5">
          {p.debtSymbols[0] && <TokenLogo symbol={p.debtSymbols[0]} size={15} />}
          <span className="t-num text-ink">{fmtCompactUsd(p.debtUsd)}</span>
        </span>
      </td>
      <td className="t-num text-right text-body">{fmtCompactUsd(p.collateralUsd)}</td>
      <td className="t-num text-right text-body">{fmtNum(p.health.now, 3)}</td>
      <td>
        <span className="inline-flex items-center gap-2">
          <NumberDrawer
            provenance={positionHealthProv(p, asOf)}
            className={cn("t-num", p.lowConfidence ? "text-grey-value" : "text-ink")}
          >
            {fmtNum(p.health.shadow, 3)}
          </NumberDrawer>
          {level && (
            <RiskBadge level={level} muted={p.lowConfidence}>
              {LEVEL_TEXT[level]}
            </RiskBadge>
          )}
        </span>
      </td>
      <td className={cn("t-num text-right", p.lowConfidence ? "text-grey-value" : "text-body")}>
        {fmtNum(p.health.conservative, 3)}
      </td>
      <td className="text-right">
        <NumberDrawer provenance={positionDistanceProv(p, asOf)} className="t-num text-ink">
          {fmtPct(p.distance, 1)}
        </NumberDrawer>
      </td>
      <td className="t-num text-right text-body">
        {p.liquidationPrice === null ? DASH : fmtUsd(p.liquidationPrice)}
        {p.liquidationAsset && p.liquidationPrice !== null && (
          <div className="text-[11px] text-faint">{p.liquidationAsset}</div>
        )}
      </td>
      <td className="pr-5! text-right">
        <a
          href={p.openHref}
          data-testid="open-position"
          className="inline-flex h-8 items-center gap-1 rounded-[10px] border border-line px-2.5 text-[12px] font-medium text-ink transition-colors hover:bg-surface-2"
        >
          Open <Icon name="arrowUpRight" className="size-3.5" />
        </a>
      </td>
    </tr>
  );
}

function PositionCard({ p, rank, asOf }: { p: LenderPosition; rank: number; asOf: string | null }) {
  const level = healthLevel(p.health.shadow);
  return (
    <li className="flex flex-col gap-3 px-4 py-4" data-testid="lender-card">
      <div className="flex items-center gap-3">
        <span className="t-num w-6 text-[12px] text-muted">{rank}</span>
        <LogoStack symbols={p.assets} size={28} />
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-semibold text-ink">{p.assets.join(" + ")}</span>
          <span className="flex items-center gap-1.5 text-[12px] text-muted">
            <ProtocolLogo protocol={p.protocol} size={13} />
            <span className="truncate">{p.marketName}</span>
          </span>
        </span>
        <a
          href={p.openHref}
          className="inline-flex h-8 items-center gap-1 rounded-[10px] border border-line px-2.5 text-[12px] font-medium text-ink"
        >
          Open <Icon name="arrowUpRight" className="size-3.5" />
        </a>
      </div>
      <div className="grid grid-cols-3 gap-2 rounded-[14px] bg-surface-2/60 p-3 text-[12px]">
        <div>
          <div className="text-muted">Debt</div>
          <div className="t-num text-ink">{fmtCompactUsd(p.debtUsd)}</div>
        </div>
        <div>
          <div className="text-muted">Now / shadow</div>
          <NumberDrawer
            provenance={positionHealthProv(p, asOf)}
            className={cn("t-num", p.lowConfidence ? "text-grey-value" : "text-ink")}
          >
            {fmtNum(p.health.now, 2)} / {fmtNum(p.health.shadow, 2)}
          </NumberDrawer>
        </div>
        <div className="flex flex-col items-end justify-center">
          {level && (
            <RiskBadge level={level} muted={p.lowConfidence}>
              {LEVEL_TEXT[level]}
            </RiskBadge>
          )}
        </div>
      </div>
    </li>
  );
}
