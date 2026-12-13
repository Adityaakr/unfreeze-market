"use client";

import { cn } from "@/lib/cn";
import { fmtNum, fmtPct, fmtUsd, fmtCompactUsd } from "@/lib/format";
import type { LoanView } from "@/lib/desk/types";
import { NumberDrawer, RiskBadge, healthLevel } from "@/components/risk";
import { Icon } from "@/components/ui/icon";
import { LogoStack, ProtocolLogo, TokenLogo } from "@/components/tokens/token-logo";

const LEVEL_TEXT = { safe: "Safe", watch: "Watch", "at-risk": "At risk" } as const;

function stockSymbols(l: LoanView) {
  const s = l.collateral.filter((c) => c.isStock).map((c) => c.symbol);
  return s.length ? s : l.collateral.map((c) => c.symbol);
}

/** One row per loan: collateral, debt, health now / shadow / band low, odds by T2, cost. */
export function PositionsTable({ loans }: { loans: LoanView[] }) {
  const jump = (id: string) =>
    document.getElementById(`loan-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  return (
    <div className="app-card overflow-hidden" data-testid="positions-table">
      <div className="flex items-center gap-3 border-b border-line px-5 py-4">
        <span className="grid size-9 place-items-center rounded-[11px] border border-line bg-surface-2 text-ink">
          <Icon name="layers" className="size-[18px]" />
        </span>
        <div>
          <div className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
            Stock-backed loans{" "}
            <span className="t-num ml-1 text-[12px] font-normal text-muted">{loans.length}</span>
          </div>
          <div className="text-[12px] text-muted">
            Restated at the shadow price and projected to the unfreeze
          </div>
        </div>
      </div>
      <div className="hidden md:block">
        <table className="w-full text-[13px]">
          <thead className="text-[11.5px] text-muted">
            <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:font-medium">
              <th className="pl-5! text-left">Loan</th>
              <th className="text-right">Collateral</th>
              <th className="text-right">Debt</th>
              <th className="text-right">Health now</th>
              <th className="text-left">At shadow</th>
              <th className="text-right">Band low</th>
              <th className="text-right">Liquidation by T2</th>
              <th className="text-right">Cost if liquidated</th>
              <th className="pr-5! text-right" />
            </tr>
          </thead>
          <tbody>
            {loans.map((l) => {
              const level = healthLevel(l.health.shadow);
              const t2 = l.probability?.t2 ?? null;
              return (
                <tr
                  key={l.id}
                  data-testid="position-row"
                  className="cursor-pointer border-t border-line align-middle transition-colors hover:bg-surface-2/60 [&>td]:px-4 [&>td]:py-3.5"
                  onClick={() => jump(l.id)}
                >
                  <td className="pl-5!">
                    <div className="flex items-center gap-3">
                      <LogoStack symbols={stockSymbols(l)} size={30} />
                      <div className="min-w-0">
                        <div className="text-[14px] font-semibold text-ink">
                          {stockSymbols(l).join(" + ")}
                        </div>
                        <div className="flex items-center gap-1.5 text-[12px] text-muted">
                          <ProtocolLogo protocol={l.protocol} size={14} />
                          <span className="truncate">{l.marketName}</span>
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="t-num text-right text-ink">{fmtCompactUsd(l.collateralUsd)}</td>
                  <td className="text-right">
                    <span className="inline-flex items-center justify-end gap-1.5">
                      {l.debt[0] && <TokenLogo symbol={l.debt[0].symbol} size={16} />}
                      <span className="t-num text-ink">{fmtCompactUsd(l.debtUsd)}</span>
                    </span>
                  </td>
                  <td className="t-num text-right text-ink">{fmtNum(l.health.now, 3)}</td>
                  <td>
                    <span className="inline-flex items-center gap-2">
                      <span
                        className={cn("t-num", l.lowConfidence ? "text-grey-value" : "text-ink")}
                      >
                        {fmtNum(l.health.shadow, 3)}
                      </span>
                      {level && (
                        <RiskBadge level={level} muted={l.lowConfidence}>
                          {LEVEL_TEXT[level]}
                        </RiskBadge>
                      )}
                    </span>
                  </td>
                  <td
                    className={cn(
                      "t-num text-right",
                      l.lowConfidence ? "text-grey-value" : "text-ink",
                    )}
                  >
                    {fmtNum(l.health.conservative, 3)}
                  </td>
                  <td className="t-num text-right text-ink">
                    {t2
                      ? t2.passed
                        ? "passed"
                        : fmtPct(t2.p, t2.p < 0.01 && t2.p > 0 ? 2 : 1, false)
                      : "—"}
                  </td>
                  <td className="text-right" onClick={(e) => e.stopPropagation()}>
                    <NumberDrawer provenance={l.cost?.prov} className="t-num text-ink">
                      {fmtUsd(l.cost?.totalUsd ?? null, 0)}
                    </NumberDrawer>
                  </td>
                  <td className="pr-5! text-right">
                    <span className="inline-grid size-8 place-items-center rounded-full border border-line text-muted">
                      <Icon name="chevDown" className="size-4" />
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-line md:hidden">
        {loans.map((l) => {
          const level = healthLevel(l.health.shadow);
          return (
            <li key={l.id}>
              <button
                type="button"
                onClick={() => jump(l.id)}
                className="flex w-full items-center gap-3 px-4 py-3.5 text-left"
              >
                <LogoStack symbols={stockSymbols(l)} size={30} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-semibold text-ink">
                    {stockSymbols(l).join(" + ")}
                  </span>
                  <span className="flex items-center gap-1.5 text-[12px] text-muted">
                    <ProtocolLogo protocol={l.protocol} size={14} />
                    <span className="truncate">{l.marketName}</span>
                  </span>
                </span>
                <span className="flex flex-col items-end gap-1">
                  <span className="t-num text-[13px] text-ink">{fmtCompactUsd(l.debtUsd)}</span>
                  {level && (
                    <RiskBadge level={level} muted={l.lowConfidence}>
                      {fmtNum(l.health.shadow, 2)} {LEVEL_TEXT[level].toLowerCase()}
                    </RiskBadge>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
