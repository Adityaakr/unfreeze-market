"use client";

import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { fmtNum, fmtTimeUtc } from "@/lib/format";
import { appearSpring } from "@/lib/motion";
import type { DeskData, DeskRow } from "@/lib/desk/types";
import { CoinGeckoAttribution, NumberDrawer, PricePair } from "@/components/risk";
import { MockIcon } from "@/components/mocks/mock-chrome";
import { Checkpoints, GradeChip, MixBar, ModeChip, Notice } from "./bits";

const REFRESH_MS = 60_000;

/** Polls /api/desk in live mode. Demo data never changes. */
function useDesk(initial: DeskData) {
  const [polled, setPolled] = useState<DeskData | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const data =
    polled && polled.mode === initial.mode && polled.clock.now > initial.clock.now ? polled : initial;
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

export function DeskView({ initial }: { initial: DeskData }) {
  const { data, updatedAt } = useDesk(initial);
  const reduce = useReducedMotion();
  const collateral = data.rows.filter((r) => r.markets.length > 0);
  const frozen = collateral.filter((r) => r.markets.some((m) => m.mode === "frozen")).length;
  const gaps = collateral.map((r) => r.gap).filter((g): g is number => g !== null);
  const widest = collateral.reduce<DeskRow | null>(
    (m, r) => (r.gap !== null && (m === null || Math.abs(r.gap) > Math.abs(m.gap ?? 0)) ? r : m),
    null,
  );
  const median = gaps.length ? [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)]! : null;

  return (
    <div className="flex flex-col gap-6">
      {data.notice && <Notice>{data.notice}</Notice>}
      <Checkpoints clock={data.clock} mode={data.mode} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Assets on a frozen oracle" value={`${frozen} / ${collateral.length}`} sub="Kamino · Jupiter Lend" />
        <Stat
          label="Median gap"
          value={median === null ? "—" : `${median > 0 ? "+" : ""}${(median * 100).toFixed(2)}%`}
          sub="shadow vs oracle"
        />
        <Stat
          label="Widest gap"
          value={widest?.gap != null ? `${widest.gap > 0 ? "+" : ""}${(widest.gap * 100).toFixed(2)}%` : "—"}
          sub={widest ? `${widest.asset} · ${widest.markets[0]?.marketName ?? ""}` : "—"}
        />
        <Stat
          label={data.mode === "demo" ? "Snapshot" : "Recorder"}
          value={
            data.mode === "demo"
              ? fmtTimeUtc(data.clock.now).slice(5)
              : data.recorder?.ageSec != null
                ? `${fmtNum(data.recorder.ageSec / 60, 0)} min ago`
                : "—"
          }
          sub={data.mode === "demo" ? "demo mode" : "last minute tick"}
        />
      </div>

      <section className="overflow-hidden rounded-card border border-line bg-white" aria-label="Collateral assets">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-2 px-5 py-3.5">
          <div className="flex items-center gap-2 text-[15px] font-medium text-ink">
            <MockIcon name="desk" className="size-4 text-muted" /> Collateral assets
            <span className="t-num text-[12px] font-normal text-muted">{data.rows.length}</span>
          </div>
          <div className="flex items-center gap-4">
            {data.mode === "live" && (
              <span className="t-num text-[11px] text-muted" suppressHydrationWarning>
                auto-refresh 60s{updatedAt ? ` · ${updatedAt.toISOString().slice(11, 19)} UTC` : ""}
              </span>
            )}
            <CoinGeckoAttribution />
          </div>
        </div>

        {/* Desktop table */}
        <div className="hidden lg:block">
          <table className="w-full text-[13px]" data-testid="desk-table">
            <thead className="text-[12px] text-muted">
              <tr className="[&>th]:px-5 [&>th]:py-2.5 [&>th]:text-left [&>th]:font-normal">
                <th className="w-[170px]">Asset</th>
                <th>Oracle · gap · shadow (per share)</th>
                <th className="w-[60px]">Grade</th>
                <th className="w-[210px]">Sources</th>
                <th className="w-[200px]">Markets</th>
                <th className="w-[40px]" />
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r, i) => (
                <motion.tr
                  key={r.asset}
                  data-testid="desk-row"
                  data-asset={r.asset}
                  initial={reduce ? false : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ ...appearSpring, delay: Math.min(i, 12) * 0.03 }}
                  className="border-t border-line-2 align-middle transition-colors hover:bg-off-white [&>td]:px-5 [&>td]:py-3"
                >
                  <td>
                    <Link href={`/app/desk/${r.asset}`} className="group flex flex-col">
                      <span className="font-medium text-ink group-hover:text-primary">{r.asset}</span>
                      <span className="text-[11px] text-muted">{r.name}</span>
                    </Link>
                  </td>
                  <td>
                    <PricePair
                      size="sm"
                      oracle={r.oracle}
                      shadow={r.shadow}
                      band={r.band}
                      grade={r.grade}
                      oracleUpdatedAt={r.oracleUpdatedAt}
                      oracleProvenance={r.prov.oracle}
                      shadowProvenance={r.prov.shadow}
                      className="max-w-[420px]"
                    />
                  </td>
                  <td>
                    <GradeChip grade={r.grade} />
                  </td>
                  <td>
                    <NumberDrawer provenance={r.prov.sources} className="block w-full text-left">
                      <span className="t-num text-[12px] text-ink">{r.sources ?? "—"} live</span>
                      <MixBar mix={r.mix} className="mt-1" />
                    </NumberDrawer>
                  </td>
                  <td>
                    <MarketList row={r} />
                  </td>
                  <td>
                    <Link
                      href={`/app/desk/${r.asset}`}
                      aria-label={`Open ${r.asset}`}
                      className="grid size-8 place-items-center rounded-full border border-line text-ink transition-colors hover:bg-black hover:text-white"
                    >
                      <MockIcon name="chev" className="size-4" />
                    </Link>
                  </td>
                </motion.tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Phone and tablet cards */}
        <ul className="divide-y divide-line-2 lg:hidden" data-testid="desk-cards">
          {data.rows.map((r) => (
            <li key={r.asset} className="flex flex-col gap-3 px-4 py-4" data-testid="desk-card" data-asset={r.asset}>
              <div className="flex items-center justify-between gap-3">
                <Link href={`/app/desk/${r.asset}`} className="flex items-center gap-2">
                  <span className="font-medium text-ink">{r.asset}</span>
                  <span className="text-[12px] text-muted">{r.name}</span>
                </Link>
                <div className="flex items-center gap-2">
                  <GradeChip grade={r.grade} />
                  <Link
                    href={`/app/desk/${r.asset}`}
                    aria-label={`Open ${r.asset}`}
                    className="grid size-8 place-items-center rounded-full border border-line text-ink"
                  >
                    <MockIcon name="chev" className="size-4" />
                  </Link>
                </div>
              </div>
              <PricePair
                size="sm"
                oracle={r.oracle}
                shadow={r.shadow}
                band={r.band}
                grade={r.grade}
                oracleUpdatedAt={r.oracleUpdatedAt}
                oracleProvenance={r.prov.oracle}
                shadowProvenance={r.prov.shadow}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <MarketList row={r} inline />
                <span className="t-num text-[12px] text-muted">{r.sources ?? "—"} sources</span>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function MarketList({ row, inline }: { row: DeskRow; inline?: boolean }) {
  if (!row.markets.length) return <span className="text-[12px] text-muted">Not on a lending market</span>;
  const shown = inline ? row.markets.slice(0, 2) : row.markets.slice(0, 3);
  return (
    <div className={cn("flex gap-1.5", inline ? "flex-wrap items-center" : "flex-col")}>
      {shown.map((m) => (
        <div key={m.reserve || m.market} className="flex items-center gap-2">
          <ModeChip mode={m.mode} />
          <span className="truncate text-[11px] text-body" title={m.marketName}>
            {m.marketName.replace(" Market", "").replace("Jupiter Lend ", "Jup ")}
          </span>
        </div>
      ))}
      {row.markets.length > shown.length && (
        <span className="text-[11px] text-muted">+{row.markets.length - shown.length} more</span>
      )}
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-card border border-line bg-white p-4">
      <div className="text-[12px] text-muted">{label}</div>
      <div className="t-num mt-1.5 truncate text-[20px] leading-7 font-medium text-ink" suppressHydrationWarning>
        {value}
      </div>
      <div className="truncate text-[11px] text-muted">{sub}</div>
    </div>
  );
}
