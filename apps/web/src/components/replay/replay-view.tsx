"use client";

import { motion, useReducedMotion } from "motion/react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { cn } from "@/lib/cn";
import { DASH, fmtCompactUsd, fmtNum, fmtPct, fmtTimeUtc, fmtUsd } from "@/lib/format";
import { appearSpring } from "@/lib/motion";
import type { Provenance } from "@/lib/provenance";
import { shortAddr } from "@/lib/desk/text";
import { repoLink } from "@/lib/replay/links";
import type { EventSummary, LiveRun, ReplayEvent, TimelineRow } from "@/lib/replay/types";
import { CoinGeckoAttribution, NumberDrawer, RiskBadge, healthLevel } from "@/components/risk";
import { SectionHead } from "@/components/app/screen";
import { Notice } from "@/components/desk/bits";
import { Icon, type IconName } from "@/components/ui/icon";
import { TabPills } from "@/components/ui/tabs";
import { AssetLogo } from "@/components/tokens/token-logo";
import { TimelineChart, type ChartMark } from "./timeline-chart";

const LEVEL_TEXT = { safe: "Safe", watch: "Watch", "at-risk": "At risk" } as const;
const HOUR = 3_600_000;

const etTime = (iso: string | number) =>
  new Date(iso).toLocaleString("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }) + " ET";

function Card({
  icon,
  title,
  children,
  className,
  aside,
  testId,
}: {
  icon: IconName;
  title: string;
  children: React.ReactNode;
  className?: string;
  aside?: React.ReactNode;
  testId?: string;
}) {
  return (
    <section className={cn("app-card overflow-hidden", className)} data-testid={testId}>
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-[11px] border border-line bg-surface-2 text-ink">
            <Icon name={icon} className="size-[18px]" />
          </span>
          <div className="text-[15px] font-semibold tracking-[-0.01em] text-ink">{title}</div>
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

function SourceLinks({ items }: { items: { label: string; path: string }[] }) {
  return (
    <div
      className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted"
      data-testid="script-links"
    >
      {items.map((i) => (
        <a
          key={i.path}
          href={repoLink(i.path)}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 hover:text-ink"
        >
          <Icon name="github" className="size-3.5" />
          {i.label}: <span className="t-num">{i.path}</span>
        </a>
      ))}
    </div>
  );
}

/** Hours from the first to the last point, for the stepper. */
function hoursOf(rows: TimelineRow[]): number[] {
  if (rows.length === 0) return [];
  const t0 = Math.ceil(new Date(rows[0]![0]).getTime() / HOUR) * HOUR;
  const t1 = new Date(rows[rows.length - 1]![0]).getTime();
  const out: number[] = [];
  for (let t = t0; t <= t1; t += HOUR) out.push(t);
  return out;
}

function rowAt(rows: TimelineRow[], ms: number): TimelineRow | null {
  let best: TimelineRow | null = null;
  for (const r of rows) {
    if (new Date(r[0]).getTime() <= ms) best = r;
    else break;
  }
  return best ?? rows[0] ?? null;
}

function useStepper(hours: number[], start: number) {
  const [idx, setIdx] = useState(() => {
    const i = hours.findIndex((h) => h >= start);
    return i === -1 ? Math.max(0, hours.length - 1) : i;
  });
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      setIdx((i) => {
        if (i >= hours.length - 1) {
          setPlaying(false);
          return i;
        }
        return i + 1;
      });
    }, 420);
    return () => clearInterval(id);
  }, [playing, hours.length]);
  const clamp = (i: number) => Math.max(0, Math.min(hours.length - 1, i));
  return {
    idx,
    ms: hours[idx] ?? null,
    playing,
    set: (i: number) => setIdx(clamp(i)),
    setMs: (ms: number) => {
      let best = 0;
      hours.forEach((h, i) => {
        if (Math.abs(h - ms) < Math.abs((hours[best] ?? 0) - ms)) best = i;
      });
      setIdx(best);
    },
    toggle: () => {
      if (!playing && idx >= hours.length - 1) setIdx(0);
      setPlaying((p) => !p);
    },
  };
}

function Stepper({ s, hours }: { s: ReturnType<typeof useStepper>; hours: number[] }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center" data-testid="stepper">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          aria-label="Previous hour"
          onClick={() => s.set(s.idx - 1)}
          className="grid size-9 place-items-center rounded-[11px] border border-line text-ink hover:bg-surface-2"
        >
          <Icon name="chev" className="size-4 rotate-180" />
        </button>
        <button
          type="button"
          aria-label={s.playing ? "Pause" : "Play"}
          data-testid="stepper-play"
          onClick={s.toggle}
          className="grid h-9 min-w-16 place-items-center rounded-[11px] bg-paper px-3 text-[13px] font-medium text-night"
        >
          {s.playing ? "Pause" : "Play"}
        </button>
        <button
          type="button"
          aria-label="Next hour"
          data-testid="stepper-next"
          onClick={() => s.set(s.idx + 1)}
          className="grid size-9 place-items-center rounded-[11px] border border-line text-ink hover:bg-surface-2"
        >
          <Icon name="chev" className="size-4" />
        </button>
      </div>
      <input
        type="range"
        min={0}
        max={Math.max(0, hours.length - 1)}
        value={s.idx}
        onChange={(e) => s.set(Number(e.target.value))}
        aria-label="Hour"
        className="min-w-0 flex-1 accent-primary"
      />
      <span className="t-num text-[13px] text-ink" data-testid="stepper-time">
        {s.ms !== null ? etTime(s.ms) : DASH}
      </span>
    </div>
  );
}

function Readout({ row, oracleLabel }: { row: TimelineRow | null; oracleLabel: string }) {
  const s = row?.[1] ?? null;
  const o = row?.[5] ?? null;
  const gap = s !== null && o ? s / o - 1 : null;
  const cells: [string, string, string?][] = [
    [oracleLabel, fmtUsd(o)],
    ["Shadow", fmtUsd(s), row ? `band ${fmtUsd(row[2])} to ${fmtUsd(row[3])}` : undefined],
    ["Gap S / O − 1", fmtPct(gap, 2)],
    ["Sources live", row?.[4] === null || row?.[4] === undefined ? DASH : String(row[4])],
  ];
  return (
    <dl className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="readout">
      {cells.map(([k, v, sub]) => (
        <div key={k} className="rounded-[14px] bg-surface-2/60 px-4 py-3">
          <dt className="text-[12px] text-muted">{k}</dt>
          <dd className="t-num text-[18px] text-ink">{v}</dd>
          {sub && <dd className="t-num text-[11px] text-faint">{sub}</dd>}
        </div>
      ))}
    </dl>
  );
}

function HealthPair({ o, s }: { o: number | null; s: number | null }) {
  const lv = healthLevel(s);
  return (
    <span className="inline-flex items-center gap-2">
      <span className="t-num text-body">{fmtNum(o, 3)}</span>
      <span className="text-faint">→</span>
      <span className="t-num text-ink">{fmtNum(s, 3)}</span>
      {lv && <RiskBadge level={lv}>{LEVEL_TEXT[lv]}</RiskBadge>}
    </span>
  );
}

export function ReplayView({
  events,
  event,
  live,
  selected,
}: {
  events: EventSummary[];
  event: ReplayEvent | null;
  live: LiveRun | null;
  selected: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();
  const go = (q: string) => start(() => router.push(`${pathname}?${q}`, { scroll: false }));
  const tabs = [
    ...events.map((e) => ({
      key: e.id,
      label: e.title.split(":")[0] ?? e.title,
      icon: "replay" as const,
    })),
    { key: "live", label: "This weekend, live", icon: "clock" as const },
  ];
  return (
    <div className={cn("flex flex-col gap-8", pending && "opacity-70 transition-opacity")}>
      <section>
        <SectionHead
          title="Weekend"
          description="Three November Nvidia weekends replayed from CoinGecko pool candles and Kamino loan history, then this weekend as the recorder sees it."
          aside={<CoinGeckoAttribution />}
        />
        <TabPills
          label="Weekend"
          items={tabs}
          value={selected}
          onChange={(k) => go(`event=${k}`)}
        />
      </section>
      {selected === "live" ? (
        live ? (
          <LiveView run={live} onAsset={(a) => go(`event=live&asset=${a}`)} />
        ) : (
          <Notice>No live run is recorded for this weekend yet.</Notice>
        )
      ) : event ? (
        <EventView key={event.id} ev={event} />
      ) : null}
    </div>
  );
}

function EventView({ ev }: { ev: ReplayEvent }) {
  const reduce = useReducedMotion();
  const hours = useMemo(() => hoursOf(ev.timeline), [ev.timeline]);
  const s = useStepper(hours, new Date(ev.times.T1).getTime() - 6 * HOUR);
  const row = s.ms !== null ? rowAt(ev.timeline, s.ms) : null;
  const marks: ChartMark[] = [
    { t: ev.times.fridayClose, label: "Fri close", kind: "context" },
    { t: ev.times.freeze, label: "Freeze", kind: "context" },
    { t: ev.times.T1, label: "T1", kind: "checkpoint" },
    { t: ev.times.T2, label: "T2", kind: "checkpoint" },
  ];
  const ref = ev.reference;
  const L = ev.loans;
  const nobodyHurt = L.atT1.belowOneAtShadow === 0 && L.beforeOpen.belowOneAtShadow === 0;
  const nearest = L.nearestAtShadow[0];
  const prov = (label: string, formula: string, inputs: Provenance["inputs"]): Provenance => ({
    label,
    formula,
    inputs,
    sources: [
      ev.script,
      ev.dataset,
      "CoinGecko /onchain/networks/solana/pools/{pool}/ohlcv/minute",
    ],
    asOf: ev.generatedAt,
  });
  const loansAt = (ms: number | null) =>
    L.shown.map((l) => {
      let h: (typeof l.hourly)[number] | null = null;
      if (ms !== null) for (const r of l.hourly) if (new Date(r[0]).getTime() <= ms) h = r;
      return { l, h };
    });
  return (
    <motion.div
      initial={reduce ? false : { opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={appearSpring}
      className="flex flex-col gap-6"
      data-testid="replay-event"
    >
      <div className="app-card flex flex-col gap-3 p-5 md:p-6">
        <div className="flex items-center gap-3">
          <AssetLogo asset="NVDA" size={36} />
          <div>
            <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-ink">{ev.title}</h2>
            <p className="text-[14px] text-body">{ev.question}</p>
          </div>
        </div>
        {ev.publishedClaim && (
          <p className="text-[13px] text-muted">Published: {ev.publishedClaim}</p>
        )}
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            ["Friday close", fmtUsd(ref.fridayClose), "NVDA, daily bar"],
            ["Monday open", fmtUsd(ref.mondayOpen), `gap ${fmtPct(ref.gapPct, 2)}`],
            [
              "Shadow at T1",
              fmtUsd(ev.shadow.atT1.price),
              `${fmtPct(ev.shadow.atT1.vsOraclePct ?? null, 2)} vs frozen`,
            ],
            [
              "Shadow at T2 vs open",
              fmtPct(ev.shadow.atT2.errorVsOpenPct ?? null, 2),
              `frozen price was ${fmtPct(ev.shadow.frozenErrorVsOpenPct, 2)} off`,
            ],
          ].map(([k, v, sub]) => (
            <div key={k} className="rounded-[14px] bg-surface-2/60 px-4 py-3">
              <dt className="text-[12px] text-muted">{k}</dt>
              <dd>
                <NumberDrawer
                  provenance={prov(
                    k!,
                    "Shadow: reserve-weighted (cap $2M) median of NVDAx pool minute closes; error = shadow / Monday open − 1",
                    [
                      { name: "Pools", value: String(ev.shadow.pools) },
                      { name: "Friday close", value: fmtUsd(ref.fridayClose) },
                      { name: "Monday open", value: fmtUsd(ref.mondayOpen) },
                    ],
                  )}
                  className="t-num text-[18px] text-ink"
                >
                  {v}
                </NumberDrawer>
              </dd>
              <dd className="t-num text-[11px] text-faint">{sub}</dd>
            </div>
          ))}
        </dl>
      </div>

      <Card
        icon="chart"
        title="Oracle against shadow, every 5 minutes"
        testId="replay-chart"
        aside={
          <span className="t-num text-[12px] text-muted">n = {ev.timeline.length} points</span>
        }
      >
        <div className="flex flex-col gap-4 p-4 md:p-5">
          <TimelineChart
            rows={ev.timeline}
            marks={marks}
            levels={[
              { price: ref.fridayClose, label: "Fri close" },
              { price: ref.mondayOpen, label: "Mon open" },
            ]}
            cursor={s.ms}
            onCursor={s.setMs}
            testId="timeline"
          />
          <Stepper s={s} hours={hours} />
          <Readout row={row} oracleLabel="Oracle (Kamino xStocks)" />
          <SourceLinks
            items={[
              { label: "Script", path: ev.script },
              { label: "Data", path: ev.dataset },
              { label: "Chart", path: ev.chart },
            ]}
          />
        </div>
      </Card>

      <Card
        icon="position"
        title="Each loan's health at both prices"
        testId="replay-loans"
        aside={
          <span className="t-num text-[12px] text-muted">
            {L.shown.length} shown of {L.loansWithHourlyRows} with hourly rows · {L.loansWithDebt}{" "}
            with debt
          </span>
        }
      >
        <p className="px-5 pt-4 text-[13px] text-muted">
          At <span className="t-num text-body">{s.ms !== null ? etTime(s.ms) : DASH}</span>: health
          at the oracle → at the shadow price. {L.note}
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-[13px]">
            <thead className="text-[11.5px] text-muted">
              <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:font-medium">
                <th className="pl-5! text-left">Obligation</th>
                <th className="text-left">Market</th>
                <th className="text-right">Debt</th>
                <th className="text-left">Oracle → shadow</th>
                <th className="pr-5! text-right">Lowest at shadow</th>
              </tr>
            </thead>
            <tbody>
              {loansAt(s.ms).map(({ l, h }) => (
                <tr
                  key={l.obligation}
                  className="border-t border-line [&>td]:px-4 [&>td]:py-3"
                  data-testid="replay-loan"
                >
                  <td className="t-num pl-5! text-ink" title={l.obligation}>
                    {shortAddr(l.obligation)}
                  </td>
                  <td className="text-body">{l.market}</td>
                  <td className="t-num text-right text-ink">
                    {fmtCompactUsd(h?.[3] ?? l.debtUsd)}
                  </td>
                  <td>
                    {h ? (
                      <HealthPair o={h[1]} s={h[2]} />
                    ) : (
                      <span className="text-muted">{DASH}</span>
                    )}
                  </td>
                  <td className="t-num pr-5! text-right text-body">
                    {fmtNum(l.minHealthAtShadowDuringFreeze, 3)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <section>
        <SectionHead title="What happened at the unfreeze" />
        <div className="grid gap-3 md:grid-cols-2">
          {ev.markets.map((m) => (
            <div
              key={m.key}
              className="app-card flex flex-col gap-3 p-5"
              data-testid="unfreeze-market"
            >
              <div className="text-[15px] font-semibold text-ink">{m.market}</div>
              <dl className="grid grid-cols-3 gap-3 text-[12px]">
                <div>
                  <dt className="text-muted">Held</dt>
                  <dd className="t-num text-[16px] text-ink">{fmtUsd(m.frozenPrice)}</dd>
                  <dd className="t-num text-faint">{m.hoursHeld} hours</dd>
                </div>
                <div>
                  <dt className="text-muted">First new price</dt>
                  <dd className="t-num text-[16px] text-ink">{fmtUsd(m.unfreezePrice)}</dd>
                  <dd className="t-num text-faint">{fmtTimeUtc(m.unfreezeHour)}</dd>
                </div>
                <div>
                  <dt className="text-muted">Step</dt>
                  <dd className="t-num text-[16px] text-ink">{fmtPct(m.stepPct, 2)}</dd>
                </div>
              </dl>
              {m.nvdaxBorrowedDuringFreeze && (
                <p className="text-[12.5px] text-muted">
                  NVDAx borrowed from this market:{" "}
                  {fmtNum(m.nvdaxBorrowedDuringFreeze.startTokens, 1)} → peak{" "}
                  {fmtNum(m.nvdaxBorrowedDuringFreeze.maxTokens, 1)} →{" "}
                  {fmtNum(m.nvdaxBorrowedDuringFreeze.afterUnfreezeTokens, 1)} tokens after the
                  unfreeze.
                </p>
              )}
            </div>
          ))}
        </div>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <div className="app-card p-5" data-testid="unfreeze-loans">
            <div className="mb-2 text-[15px] font-semibold text-ink">Loans</div>
            <p className="text-[14px] leading-[22px] text-body">
              {nobodyHurt ? (
                <>
                  No loan was below health 1 at either price at T1 or before the open (
                  <span className="t-num">n = {L.atT1.loans}</span> loans with hourly rows,{" "}
                  <span className="t-num">{fmtCompactUsd(L.atT1.debtUsd)}</span> of debt).
                  {nearest && (
                    <>
                      {" "}
                      The nearest at the shadow price,{" "}
                      <span className="t-num">{shortAddr(nearest.obligation)}</span> (
                      <span className="t-num">{fmtCompactUsd(nearest.debtUsd)}</span>), came to{" "}
                      <span className="t-num">
                        {fmtNum(nearest.minHealthAtShadowDuringFreeze, 3)}
                      </span>
                      .
                    </>
                  )}
                </>
              ) : (
                <>
                  Before the open, <span className="t-num">{L.beforeOpen.belowOneAtShadow}</span> of{" "}
                  <span className="t-num">{L.beforeOpen.loans}</span> loans sat below health 1 at
                  the shadow price (
                  <span className="t-num">{fmtUsd(L.beforeOpen.debtBelowOneAtShadowUsd, 0)}</span>{" "}
                  of debt) while <span className="t-num">{L.beforeOpen.belowOneAtOracle}</span> did
                  at the oracle (<span className="t-num">n = {L.beforeOpen.loans}</span> loans with
                  hourly rows).
                  {nearest && (
                    <>
                      {" "}
                      Lowest: <span className="t-num">{shortAddr(nearest.obligation)}</span> at{" "}
                      <span className="t-num">
                        {fmtNum(nearest.minHealthAtShadowDuringFreeze, 3)}
                      </span>
                      .
                    </>
                  )}
                </>
              )}
            </p>
            <dl className="mt-3 grid grid-cols-3 gap-3 text-[12px]">
              <div>
                <dt className="text-muted">Watch at shadow, T1</dt>
                <dd className="t-num text-[15px] text-ink">
                  {fmtCompactUsd(L.atT1.watchAtShadowUsd)}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Watch, before open</dt>
                <dd className="t-num text-[15px] text-ink">
                  {fmtCompactUsd(L.beforeOpen.watchAtShadowUsd)}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Liquidations</dt>
                <dd className="t-num text-[15px] text-ink">{L.liquidations.length}</dd>
                <dd className="t-num text-faint">{L.liquidationsDuringFreeze} during the freeze</dd>
              </div>
            </dl>
          </div>
          <div className="app-card overflow-hidden" data-testid="unfreeze-liquidations">
            <div className="border-b border-line px-5 py-4 text-[15px] font-semibold text-ink">
              Liquidations in the window{" "}
              <span className="t-num text-[12px] font-normal text-muted">
                n = {L.liquidations.length}
              </span>
            </div>
            {L.liquidations.length === 0 ? (
              <p className="px-5 py-4 text-[14px] text-body">None.</p>
            ) : (
              <ul className="max-h-[220px] divide-y divide-line overflow-y-auto">
                {L.liquidations.slice(0, 40).map((x) => (
                  <li
                    key={x.signature}
                    className="flex items-center justify-between gap-3 px-5 py-2.5 text-[12.5px]"
                  >
                    <span className="t-num text-body">{fmtTimeUtc(x.time)}</span>
                    <span className="t-num text-ink">{fmtUsd(x.repaidUsd, 0)} repaid</span>
                    <span className="text-muted">{x.seized}</span>
                    <a
                      href={`https://solscan.io/tx/${x.signature}`}
                      target="_blank"
                      rel="noreferrer"
                      className="t-num text-muted hover:text-ink"
                    >
                      tx
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card icon="snow" title="Borrowing during the freeze" testId="replay-draws">
          <p className="px-5 pt-4 text-[13px] leading-5 text-muted">
            <span className="t-num text-body">{L.freezeActionSummary.borrows}</span> borrows (
            <span className="t-num text-body">
              {fmtCompactUsd(L.freezeActionSummary.borrowUsd)}
            </span>
            ) and <span className="t-num text-body">{L.freezeActionSummary.withdrawals}</span>{" "}
            withdrawals (
            <span className="t-num text-body">
              {fmtCompactUsd(L.freezeActionSummary.withdrawUsd)}
            </span>
            ) across <span className="t-num text-body">{L.freezeActionSummary.obligations}</span>{" "}
            obligations. Each of the largest is checked against the shadow price in its hour:
            flagged when it passed at the frozen price and the shadow price would have refused it.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-[12.5px]">
              <thead className="text-[11px] text-muted">
                <tr className="[&>th]:px-4 [&>th]:py-2.5 [&>th]:font-medium">
                  <th className="pl-5! text-left">Time</th>
                  <th className="text-left">Action</th>
                  <th className="text-right">USD</th>
                  <th className="text-left">H oracle → shadow</th>
                  <th className="pr-5! text-right">Stale only</th>
                </tr>
              </thead>
              <tbody>
                {L.draws.map((d) => (
                  <tr key={d.signature} className="border-t border-line [&>td]:px-4 [&>td]:py-2.5">
                    <td className="t-num pl-5! text-body">{fmtTimeUtc(d.t).slice(5, 16)}</td>
                    <td className="text-ink">
                      {d.kind} {d.token}
                    </td>
                    <td className="t-num text-right text-ink">{fmtUsd(d.usd, 0)}</td>
                    <td className="t-num text-body">
                      {fmtNum(d.healthAtOracle, 3)} → {fmtNum(d.healthAtShadow, 3)}
                    </td>
                    <td className="t-num pr-5! text-right text-ink">
                      {d.staleOnly === null ? DASH : d.staleOnly ? "yes" : "no"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="px-5 py-3 text-[12px] text-muted">
            Borrow floor: health at least liquidation LTV / max LTV (xStocks 0.65 / 0.55, Sentora
            0.73 / 0.62).
          </p>
        </Card>
        <Card
          icon="clock"
          title="When the token market priced the Monday move"
          testId="replay-priced"
        >
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px]">
              <thead className="text-[11px] text-muted">
                <tr className="[&>th]:px-4 [&>th]:py-2.5 [&>th]:font-medium">
                  <th className="pl-5! text-left">Share of the gap</th>
                  <th className="text-right">Price</th>
                  <th className="text-left">First reached</th>
                  <th className="pr-5! text-right">Hours before T2</th>
                </tr>
              </thead>
              <tbody>
                {ev.firstPriced.map((f) => (
                  <tr key={f.share} className="border-t border-line [&>td]:px-4 [&>td]:py-2.5">
                    <td className="t-num pl-5! text-ink">{fmtPct(f.share, 0, false)}</td>
                    <td className="t-num text-right text-body">{fmtUsd(f.price)}</td>
                    <td className="t-num text-body">{f.firstAt ? etTime(f.firstAt) : DASH}</td>
                    <td className="t-num pr-5! text-right text-ink">
                      {fmtNum(f.hoursBeforeT2, 1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="border-t border-line px-5 py-3">
            <div className="mb-2 text-[12px] text-muted">Shadow lows by session</div>
            <ul className="flex flex-col gap-1.5 text-[12.5px]">
              {ev.byWindow.map((w) => (
                <li key={w.window} className="flex justify-between gap-3">
                  <span className="text-body">{w.window}</span>
                  <span className="t-num text-ink">
                    {fmtUsd(w.shadowLow.price)}{" "}
                    <span className="text-muted">
                      ({fmtPct(w.shadowLow.shareOfMondayMove ?? null, 0, false)} of the move)
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
          {ev.fiveMinuteMove && (
            <p className="border-t border-line px-5 py-3 text-[12.5px] text-body">
              Five-minute move: shadow {fmtUsd(ev.fiveMinuteMove.fromPrice)} →{" "}
              {fmtUsd(ev.fiveMinuteMove.toPrice)} ({fmtPct(ev.fiveMinuteMove.risePct, 1)}) on{" "}
              <span className="t-num">
                {ev.fiveMinuteMove.deepestPool.tradesInMove.toLocaleString("en-US")}
              </span>{" "}
              trades and {fmtCompactUsd(ev.fiveMinuteMove.deepestPool.volumeUsdInMove)} in{" "}
              {ev.fiveMinuteMove.deepestPool.name}.
            </p>
          )}
        </Card>
      </div>

      <details className="app-card p-5 text-[13px] text-body" data-testid="replay-method">
        <summary className="cursor-pointer text-[14px] font-medium text-ink">
          Method and sources
        </summary>
        <ul className="mt-3 list-disc pl-5 leading-[21px]">
          {ev.method.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
        <div className="mt-3">
          <SourceLinks
            items={[
              { label: "Replay", path: ev.script },
              { label: "Loans", path: ev.loansScript },
              { label: "Dataset", path: ev.dataset },
            ]}
          />
        </div>
        <p className="mt-2 text-[12px] text-muted">Generated {fmtTimeUtc(ev.generatedAt)}.</p>
      </details>
    </motion.div>
  );
}

function LiveView({ run, onAsset }: { run: LiveRun; onAsset: (a: string) => void }) {
  const hours = useMemo(() => hoursOf(run.timeline), [run.timeline]);
  const s = useStepper(hours, Infinity);
  const row = s.ms !== null ? rowAt(run.timeline, s.ms) : null;
  const ratio = row && row[1] !== null && row[5] ? row[1] / row[5] : null;
  const marks: ChartMark[] = [
    { t: run.clock.freezeStart, label: "Freeze", kind: "context" },
    { t: run.clock.t1, label: "T1", kind: "checkpoint" },
    { t: run.clock.t2, label: "T2", kind: "checkpoint" },
  ];
  return (
    <div className="flex flex-col gap-6" data-testid="replay-live">
      {run.notice && <Notice>{run.notice}</Notice>}
      <div className="app-card flex flex-col gap-4 p-5 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-3">
          <AssetLogo asset={run.asset} size={36} />
          <div>
            <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-ink">
              {run.asset} this weekend
            </h2>
            <p className="text-[13px] text-muted">
              {run.name} · recorder since{" "}
              <span className="t-num">{fmtTimeUtc(run.recorderStart)}</span> ·{" "}
              <span className="t-num">n = {run.points}</span> minutes
              {run.mode === "demo" ? " · recorded snapshot" : ""}
            </p>
          </div>
        </div>
        <label className="flex items-center gap-2 text-[13px] text-muted">
          Asset
          <select
            value={run.asset}
            onChange={(e) => onAsset(e.target.value)}
            data-testid="live-asset"
            className="h-10 rounded-[12px] border border-line bg-surface-2 px-3 text-[14px] text-ink"
          >
            {run.assets.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>
      </div>

      <Card icon="chart" title="Oracle against shadow, live" testId="replay-chart">
        <div className="flex flex-col gap-4 p-4 md:p-5">
          {run.timeline.length > 1 ? (
            <TimelineChart
              rows={run.timeline}
              marks={marks}
              cursor={s.ms}
              onCursor={s.setMs}
              testId="timeline"
            />
          ) : (
            <p className="text-[14px] text-body">Not enough recorded minutes yet.</p>
          )}
          <Stepper s={s} hours={hours} />
          <Readout row={row} oracleLabel="Oracle (headline market)" />
          <SourceLinks
            items={[
              { label: "Recorder", path: "apps/recorder/src/server.ts" },
              { label: "Weekend report", path: "research/scripts/live-weekend.ts" },
            ]}
          />
        </div>
      </Card>

      <section>
        <SectionHead
          title="What happens at the unfreeze"
          description="The oracle's first new price after each checkpoint, against the shadow price at the checkpoint."
        />
        <div className="grid gap-3 md:grid-cols-2" data-testid="live-checkpoints">
          {run.checkpoints.map((c) => (
            <div key={c.key} className="app-card flex flex-col gap-3 p-5">
              <div className="flex items-center justify-between">
                <span className="text-[15px] font-semibold text-ink">
                  {c.key} · {etTime(c.at)}
                </span>
                <span className="t-num text-[12px] text-muted">
                  {c.passed ? "passed" : "pending"}
                </span>
              </div>
              <dl className="grid grid-cols-3 gap-3 text-[12px]">
                <div>
                  <dt className="text-muted">Oracle before</dt>
                  <dd className="t-num text-[16px] text-ink">{fmtUsd(c.oracleBefore)}</dd>
                </div>
                <div>
                  <dt className="text-muted">First new price</dt>
                  <dd className="t-num text-[16px] text-ink">{fmtUsd(c.oracleAfter)}</dd>
                  <dd className="t-num text-faint">
                    {c.changedAt ? fmtTimeUtc(c.changedAt) : DASH}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted">Shadow {c.passed ? "at" : "now"}</dt>
                  <dd className="t-num text-[16px] text-ink">{fmtUsd(c.shadowAt)}</dd>
                  <dd className="t-num text-faint">error {fmtPct(c.errorPct, 2)}</dd>
                </div>
              </dl>
              {!c.passed && (
                <p className="text-[12.5px] text-muted">
                  Not reached yet. The step and the shadow&apos;s error fill in from the recorder
                  once the oracle moves.
                </p>
              )}
            </div>
          ))}
        </div>
      </section>

      <Card
        icon="position"
        title={`Loans holding ${run.asset}, at both prices`}
        testId="replay-loans"
        aside={
          <span className="t-num text-[12px] text-muted">
            n = {run.loanCount} loans · {fmtCompactUsd(run.loanDebtUsd)} debt
          </span>
        }
      >
        <p className="px-5 pt-4 text-[13px] leading-5 text-muted">
          Today&apos;s loans (snapshot <span className="t-num">{fmtTimeUtc(run.loansAsOf)}</span>)
          restated at the hour the stepper points to: H at shadow = H now × (1 + share × (S / O −
          1)), share being the loan&apos;s collateral value in {run.asset}. Now:{" "}
          <span className="t-num text-body">{run.belowOneAtShadow}</span> below 1 and{" "}
          <span className="t-num text-body">{run.watchAtShadow}</span> on the watch list at the
          shadow price.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-[13px]">
            <thead className="text-[11.5px] text-muted">
              <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:font-medium">
                <th className="pl-5! text-left">Loan</th>
                <th className="text-left">Market</th>
                <th className="text-right">Debt</th>
                <th className="text-right">Share</th>
                <th className="text-left">Oracle → shadow at hour</th>
                <th className="pr-5! text-right" />
              </tr>
            </thead>
            <tbody>
              {run.loans.map((l) => {
                const hs =
                  l.healthNow !== null && ratio !== null
                    ? l.healthNow * (1 + l.share * (ratio - 1))
                    : null;
                return (
                  <tr
                    key={l.id}
                    className="border-t border-line [&>td]:px-4 [&>td]:py-3"
                    data-testid="replay-loan"
                  >
                    <td className="t-num pl-5! text-ink" title={l.id}>
                      {l.id.startsWith("jup:") ? l.id : shortAddr(l.id)}
                    </td>
                    <td className="text-body">{l.marketName}</td>
                    <td className="t-num text-right text-ink">{fmtCompactUsd(l.debtUsd)}</td>
                    <td className="t-num text-right text-body">{fmtPct(l.share, 0, false)}</td>
                    <td>
                      <HealthPair o={l.healthNow} s={hs} />
                    </td>
                    <td className="pr-5! text-right">
                      <a
                        href={l.openHref}
                        className="inline-flex h-8 items-center gap-1 rounded-[10px] border border-line px-2.5 text-[12px] font-medium text-ink hover:bg-surface-2"
                      >
                        Open <Icon name="arrowUpRight" className="size-3.5" />
                      </a>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
