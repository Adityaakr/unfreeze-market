"use client";

import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/cn";
import { fmtNum, fmtPct, fmtUsd } from "@/lib/format";
import { appearSpring } from "@/lib/motion";
import type { LegView, LoanView, ProbabilityView } from "@/lib/desk/types";
import {
  CoinGeckoAttribution,
  NumberDrawer,
  PricePair,
  RiskBadge,
  healthLevel,
} from "@/components/risk";
import { GradeChip } from "@/components/desk/bits";
import { LogoStack, ProtocolLogo, TokenLogo } from "@/components/tokens/token-logo";

const FIX_LABEL = {
  "repay-from-wallet": "Repay from wallet",
  "repay-with-collateral": "Repay with collateral",
  "add-collateral": "Add collateral",
} as const;

export function LoanCard({
  loan,
  wallet,
  index,
  fixHref,
}: {
  loan: LoanView;
  wallet: string;
  index: number;
  /** Where "Fix it" goes (the devnet replica has its own fix route). */
  fixHref?: string;
}) {
  const reduce = useReducedMotion();
  const level = healthLevel(loan.health.shadow);
  return (
    <motion.article
      id={`loan-${loan.id}`}
      data-testid="loan-card"
      data-loan={loan.id}
      initial={reduce ? false : { opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...appearSpring, delay: index * 0.08 }}
      className="app-card scroll-mt-24 overflow-hidden"
    >
      <header className="flex flex-col gap-4 border-b border-line px-5 py-5 md:flex-row md:items-center md:justify-between md:px-6">
        <div className="flex min-w-0 items-center gap-3.5">
          <LogoStack symbols={loan.collateral.map((c) => c.symbol)} size={38} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-ink">
                {loan.collateral
                  .filter((c) => c.isStock)
                  .map((c) => c.symbol)
                  .join(" + ") || "Loan"}
              </h2>
              {level && (
                <RiskBadge level={level} muted={loan.lowConfidence}>
                  {level === "safe" ? "Safe" : level === "watch" ? "Watch" : "At risk"} at shadow
                </RiskBadge>
              )}
            </div>
            <div
              className="mt-1 flex min-w-0 items-center gap-1.5 text-[12px] text-muted"
              title={loan.id}
            >
              <ProtocolLogo protocol={loan.protocol} size={15} />
              <span className="truncate">
                {loan.marketName} ·{" "}
                <span className="t-num">
                  {loan.id.length > 20 ? `${loan.id.slice(0, 8)}…${loan.id.slice(-6)}` : loan.id}
                </span>
              </span>
            </div>
          </div>
        </div>
        <Link
          href={fixHref ?? `/app/fix?wallet=${wallet}&loan=${encodeURIComponent(loan.id)}`}
          data-testid="fix-it"
          className="inline-flex h-11 items-center justify-center gap-2 self-start rounded-[13px] bg-[linear-gradient(135deg,#7f7bff,#5b8dff)] px-5 text-[14px] font-medium whitespace-nowrap text-paper shadow-[0_8px_24px_-8px_rgb(110_120_255/0.6)] transition-[filter] duration-200 hover:brightness-110 md:self-auto"
        >
          Fix it
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
            <path
              d="M6 3.5 10.5 8 6 12.5"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </Link>
      </header>

      <div className="grid gap-px bg-line md:grid-cols-3">
        <HealthCell
          label="Health now"
          sub="at the oracle prices"
          value={loan.health.now}
          prov={loan.prov.healthNow}
        />
        <HealthCell
          label="Health at shadow"
          sub="stocks at the shadow price"
          value={loan.health.shadow}
          prov={loan.prov.healthShadow}
          muted={loan.lowConfidence}
        />
        <HealthCell
          label="Conservative"
          sub="stocks at the band low"
          value={loan.health.conservative}
          prov={loan.prov.healthConservative}
          muted={loan.lowConfidence}
        />
      </div>

      <div className="grid gap-6 px-5 py-5 md:px-6 lg:grid-cols-[1.5fr_1fr]">
        <div className="flex min-w-0 flex-col gap-5">
          <div className="grid grid-cols-2 gap-3">
            <MiniStat label="Collateral (oracle)">
              <NumberDrawer
                provenance={loan.prov.collateral}
                className="t-num text-[17px] font-medium text-ink"
              >
                {fmtUsd(loan.collateralUsd)}
              </NumberDrawer>
            </MiniStat>
            <MiniStat label="Debt">
              <NumberDrawer
                provenance={loan.prov.debt}
                className="t-num text-[17px] font-medium text-ink"
              >
                {fmtUsd(loan.debtUsd)}
              </NumberDrawer>
              <div className="text-[11px] text-muted">
                {loan.debt.map((d) => (
                  <NumberDrawer key={d.symbol} provenance={d.prov} className="t-num mr-2">
                    {fmtNum(d.amount, 2)} {d.symbol}
                  </NumberDrawer>
                ))}
              </div>
            </MiniStat>
          </div>
          {loan.collateral.map((c) => (
            <LegBlock key={`${c.symbol}:${c.amount}`} leg={c} />
          ))}
          <CoinGeckoAttribution />
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <ProbCell
              cp="T1"
              when="Sun 20:00 ET"
              p={loan.probability?.t1 ?? null}
              binding={loan.bindingCheckpoint === "T1"}
              muted={loan.lowConfidence}
            />
            <ProbCell
              cp="T2"
              when="by Mon 09:30 ET"
              p={loan.probability?.t2 ?? null}
              binding={loan.bindingCheckpoint === "T2"}
              muted={loan.lowConfidence}
            />
          </div>
          <div className="rounded-[16px] border border-line bg-surface-2/30 p-4">
            <div className="mb-2 text-[12px] text-muted">If it is liquidated</div>
            <dl className="flex flex-col gap-1.5 text-[13px]">
              <Row label="Penalty">
                <NumberDrawer provenance={loan.cost?.prov} className="t-num text-ink">
                  {fmtUsd(loan.cost?.penaltyUsd ?? null)}
                </NumberDrawer>
              </Row>
              <Row
                label={`Price concession${loan.cost?.concessionMethod === "jupiter-quote" ? " (Jupiter quote)" : ""}`}
              >
                <NumberDrawer provenance={loan.cost?.prov} className="t-num text-ink">
                  {loan.cost && loan.cost.concessionMethod === "jupiter-quote"
                    ? fmtUsd(loan.cost.concessionUsd)
                    : "—"}
                </NumberDrawer>
              </Row>
              <Row label="Cost if liquidated" strong>
                <NumberDrawer provenance={loan.cost?.prov} className="t-num font-medium text-ink">
                  {fmtUsd(loan.cost?.totalUsd ?? null)}
                </NumberDrawer>
              </Row>
              {loan.cost?.shortfall && <Row label="Lender shortfall flag">raised</Row>}
            </dl>
          </div>
          <div className="rounded-[16px] border border-line bg-surface-2/30 p-4">
            <div className="mb-2 text-[12px] text-muted">
              Act when expected loss &gt; cheapest fix
            </div>
            <dl className="flex flex-col gap-1.5 text-[13px]">
              <Row label="Expected loss by T2">
                <NumberDrawer provenance={loan.expectedLoss?.prov} className="t-num text-ink">
                  {fmtUsd(loan.expectedLoss?.t2 ?? null)}
                </NumberDrawer>
              </Row>
              <Row
                label={`Cheapest fix${loan.cheapestFix ? ` (${FIX_LABEL[loan.cheapestFix.kind].toLowerCase()})` : ""}`}
              >
                <NumberDrawer provenance={loan.act.prov} className="t-num text-ink">
                  {loan.fixes.some((f) => (f.amountUsd ?? 0) > 0)
                    ? fmtUsd(loan.cheapestFix?.costUsd ?? null)
                    : "not needed"}
                </NumberDrawer>
              </Row>
            </dl>
            <p
              data-testid="act-verdict"
              data-verdict={loan.act.verdict}
              className={cn(
                "mt-3 rounded-[12px] px-3 py-2.5 text-[13px] leading-5",
                loan.act.verdict === "act" &&
                  "bg-[linear-gradient(135deg,#7f7bff,#5b8dff)] text-paper",
                loan.act.verdict === "wait" && "bg-lilac-3 text-ink ring-1 ring-lilac-2",
                loan.act.verdict === "no-advice" && "bg-surface-2 text-muted ring-1 ring-line",
              )}
            >
              {loan.act.text}
            </p>
          </div>
          {loan.fixes.some((f) => (f.amountUsd ?? 0) > 0) && (
            <div className="rounded-[16px] border border-line bg-surface-2/30 p-4">
              <div className="mb-2 text-[12px] text-muted">
                Fixes to health 1.25 at the band low
              </div>
              <ul className="flex flex-col gap-1.5 text-[13px]">
                {loan.fixes.map((f) => (
                  <li
                    key={f.kind}
                    className={cn(
                      "flex items-center justify-between gap-3",
                      !f.feasible && "text-muted",
                    )}
                  >
                    <span>{FIX_LABEL[f.kind]}</span>
                    <span className="t-num text-right text-ink">
                      {f.feasible ? (
                        <>
                          {f.amountToken !== null
                            ? `${fmtNum(f.amountToken, f.amountToken < 10 ? 4 : 2)} ${fixUnit(loan, f)}`
                            : fmtUsd(f.amountUsd)}
                          <span className="ml-2 text-[11px] text-muted">
                            cost {fmtUsd(f.costUsd)}
                          </span>
                        </>
                      ) : (
                        <span title={f.reason}>not possible</span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </motion.article>
  );
}

function HealthCell({
  label,
  sub,
  value,
  prov,
  muted,
}: {
  label: string;
  sub: string;
  value: number | null;
  prov: LoanView["prov"]["healthNow"];
  muted?: boolean;
}) {
  const level = healthLevel(value);
  return (
    <div className="flex items-end justify-between gap-3 bg-surface px-5 py-4 md:px-6">
      <div>
        <div className="text-[12px] text-muted">{label}</div>
        <NumberDrawer
          provenance={prov}
          className={cn(
            "t-num text-[30px] leading-9 font-medium",
            muted ? "text-grey-value" : "text-ink",
          )}
        >
          {fmtNum(value, 3)}
        </NumberDrawer>
        <div className="text-[11px] text-muted">{sub}</div>
      </div>
      {level && <RiskBadge level={level} muted={muted} />}
    </div>
  );
}

function LegBlock({ leg }: { leg: LegView }) {
  if (!leg.isStock) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-[14px] border border-line bg-surface-2/50 px-4 py-3 text-[13px]">
        <span className="flex items-center gap-2 text-body">
          <TokenLogo symbol={leg.symbol} size={22} />
          <NumberDrawer provenance={leg.prov.amount} className="t-num text-ink">
            {fmtNum(leg.amount, leg.amount < 10 ? 4 : 2)}
          </NumberDrawer>{" "}
          {leg.symbol} <span className="text-muted">(not a stock: kept at its oracle price)</span>
        </span>
        <span className="t-num text-ink">{fmtUsd(leg.valueOracle)}</span>
      </div>
    );
  }
  return (
    <div className="rounded-[16px] border border-line bg-surface-2/30 p-4" data-testid="stock-leg">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-[14px] text-ink">
          <TokenLogo symbol={leg.symbol} size={26} />
          <NumberDrawer provenance={leg.prov.amount} className="t-num font-medium">
            {fmtNum(leg.amount, leg.amount < 10 ? 4 : 2)}
          </NumberDrawer>
          <span>{leg.symbol}</span>
          <GradeChip grade={leg.grade} />
        </div>
        <span className="t-num text-[12px] text-muted">θ {fmtPct(leg.threshold, 0, false)}</span>
      </div>
      <PricePair
        size="sm"
        oracle={leg.oracle}
        shadow={leg.shadow}
        band={leg.band}
        grade={leg.grade}
        oracleUpdatedAt={leg.oracleUpdatedAt}
        oracleProvenance={leg.prov.oracle}
        shadowProvenance={leg.prov.shadow}
      />
      <Ladder leg={leg} />
      <div className="mt-2 flex flex-wrap justify-between gap-2 text-[12px] text-muted">
        <span>
          Liquidation price{" "}
          <NumberDrawer provenance={leg.prov.liquidationPrice} className="t-num text-ink">
            {fmtUsd(leg.liquidationPrice)}
          </NumberDrawer>
        </span>
        <span>
          Distance{" "}
          <NumberDrawer provenance={leg.prov.distance} className="t-num text-ink">
            {fmtPct(leg.distanceShadow)}
          </NumberDrawer>
          <span className="t-num"> · cons. {fmtPct(leg.distanceConservative)}</span>
        </span>
      </div>
    </div>
  );
}

/** Price ladder: the liquidation price against the oracle, the shadow and its band. */
function Ladder({ leg }: { leg: LegView }) {
  const pts = leg.ladder;
  if (pts.length < 2) return null;
  const prices = pts.map((p) => p.price);
  const lo = Math.min(...prices);
  const hi = Math.max(...prices);
  const pad = (hi - lo) * 0.15 || hi * 0.01;
  const min = Math.max(0, lo - pad);
  const max = hi + pad;
  const pos = (v: number) => ((v - min) / (max - min)) * 100;
  const liq = pts.find((p) => p.kind === "liquidation");
  const bl = pts.find((p) => p.kind === "band-low");
  const bh = pts.find((p) => p.kind === "band-high");
  const marks = pts.filter(
    (p) => p.kind === "oracle" || p.kind === "shadow" || p.kind === "liquidation",
  );
  return (
    <div className="mt-4" aria-label="Price ladder" data-testid="price-ladder">
      <div className="relative h-10">
        <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-pill bg-surface-3" />
        {liq && (
          <div
            className="absolute top-1/2 left-0 h-1.5 -translate-y-1/2 rounded-l-pill bg-[repeating-linear-gradient(135deg,rgb(244_104_92/0.35)_0_3px,transparent_3px_6px)]"
            style={{ width: `${pos(liq.price)}%` }}
            title="Liquidation zone"
          />
        )}
        {bl && bh && (
          <div
            className="absolute top-1/2 h-3 -translate-y-1/2 rounded-pill bg-primary/25"
            style={{
              left: `${pos(bl.price)}%`,
              width: `${Math.max(0.6, pos(bh.price) - pos(bl.price))}%`,
            }}
          />
        )}
        {marks.map((m) => (
          <div key={m.kind} className="absolute top-0 h-full" style={{ left: `${pos(m.price)}%` }}>
            <div
              className={cn(
                "absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-surface",
                m.kind === "shadow" && "bg-primary",
                m.kind === "oracle" && "bg-ink",
                m.kind === "liquidation" && "rotate-45 rounded-[2px] bg-risk",
              )}
            />
          </div>
        ))}
      </div>
      <div className="relative h-8 text-[10px] leading-3 text-muted">
        {marks.map((m) => (
          <span
            key={m.kind}
            className={cn(
              "t-num absolute -translate-x-1/2 text-center whitespace-nowrap",
              m.kind === "oracle" ? "top-4" : "top-0",
            )}
            style={{ left: `${Math.min(92, Math.max(8, pos(m.price)))}%` }}
          >
            {m.label} {fmtUsd(m.price, m.price < 10 ? 3 : 2)}
          </span>
        ))}
      </div>
    </div>
  );
}

function ProbCell({
  cp,
  when,
  p,
  binding,
  muted,
}: {
  cp: "T1" | "T2";
  when: string;
  p: ProbabilityView | null;
  binding: boolean;
  muted?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-[16px] border p-4",
        binding ? "border-lilac-2 bg-lilac-3" : "border-line bg-surface-2/30",
      )}
      data-testid={`prob-${cp}`}
    >
      <div className="flex items-center justify-between text-[12px] text-muted">
        <span>
          <span className="t-num font-medium text-primary">{cp}</span> · {when}
        </span>
        {binding && <span className="text-[10px] text-primary">binding</span>}
      </div>
      <NumberDrawer
        provenance={p?.prov}
        className={cn(
          "t-num mt-1 block text-[24px] leading-8 font-medium",
          muted ? "text-grey-value" : "text-ink",
        )}
      >
        {p ? (p.passed ? "passed" : fmtPct(p.p, p.p < 0.01 && p.p > 0 ? 2 : 1, false)) : "—"}
      </NumberDrawer>
      {p && !p.passed && (
        <div className="t-num text-[11px] leading-4 text-muted">
          n={p.sampleSize.toLocaleString("en-US")} · {p.weekends} wknds
          {p.lowSample ? " · low sample" : ""}
          <br />
          t-fit {fmtPct(p.studentT, 1, false)} · {p.bucket}
        </div>
      )}
    </div>
  );
}

function MiniStat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-[14px] border border-line bg-surface-2/30 p-3.5">
      <div className="text-[12px] text-muted">{label}</div>
      {children}
    </div>
  );
}

function Row({
  label,
  children,
  strong,
}: {
  label: string;
  children: React.ReactNode;
  strong?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-3",
        strong && "border-t border-line pt-1.5",
      )}
    >
      <dt className={cn("text-body", strong && "font-medium text-ink")}>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** Stock fixes name the token held (TSLAx), not the underlying (TSLA); older snapshots store the latter. */
function fixUnit(loan: LoanView, f: LoanView["fixes"][number]) {
  if (f.kind === "repay-from-wallet") return f.asset;
  return (
    loan.collateral.find((c) => c.isStock && (c.asset === f.asset || c.symbol === f.asset))
      ?.symbol ?? f.asset
  );
}
