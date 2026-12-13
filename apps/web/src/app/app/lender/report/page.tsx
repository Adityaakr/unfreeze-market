import type { Metadata } from "next";
import { cookies } from "next/headers";
import { MODE_COOKIE, resolveMode } from "@/lib/desk/mode";
import { DASH, fmtCompactUsd, fmtNum, fmtPct, fmtTimeUtc, fmtUsd } from "@/lib/format";
import { buildReport } from "@/lib/lender/report";
import { loadLenderFull, marketParam } from "@/lib/lender/server";
import { PrintButton } from "@/components/lender/print-button";

export const metadata: Metadata = { title: "Weekend report" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const et = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }) + " ET";

/** Printable weekend report for curators: the Lender numbers on one page, print-friendly. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ market?: string; mode?: string }>;
}) {
  const sp = await searchParams;
  const mode = resolveMode(sp.mode, (await cookies()).get(MODE_COOKIE)?.value);
  const full = await loadLenderFull(mode, marketParam(sp.market));
  const r = buildReport(full.data, full.allPositions);
  const d = full.data;
  return (
    <article
      className="report-print mx-auto flex max-w-[960px] flex-col gap-6 text-[13.5px] leading-[21px] text-body"
      data-testid="lender-report-page"
    >
      <div className="flex flex-col gap-3 border-b border-line pb-5 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="t-eyebrow text-muted">Unfreeze · weekend report</div>
          <h1 className="mt-1 text-[30px] leading-9 font-semibold tracking-[-0.03em] text-ink">
            {d.market.label}
          </h1>
          <p className="t-num mt-1 text-[12.5px] text-muted">
            Loans as of {fmtTimeUtc(d.loansAsOf)} · computed {fmtTimeUtc(d.computedAt)} · {d.mode}
            {d.notice ? ` · ${d.notice}` : ""}
          </p>
        </div>
        <div className="flex gap-2 print:hidden">
          <a
            href={`/app/lender?market=${d.market.key}`}
            className="inline-flex h-9 items-center rounded-[11px] border border-line px-3.5 text-[13px] font-medium text-ink"
          >
            Back to Lender
          </a>
          <PrintButton />
        </div>
      </div>

      <section className="grid gap-3 sm:grid-cols-2 md:grid-cols-4">
        {[
          [
            "Total debt",
            fmtCompactUsd(r.totals.debtUsd),
            `${r.totals.loans} loans · ${r.totals.borrowers} borrowers`,
          ],
          [
            "Debt at risk (band low)",
            fmtCompactUsd(r.debtAtRisk.debtUsd),
            `${r.debtAtRisk.loans} loans · ${fmtPct(r.debtAtRisk.shareOfDebt, 2, false)}`,
          ],
          [
            "Watch list",
            fmtCompactUsd(r.watchList.debtUsd),
            `${r.watchList.loans} loans, health 1 to 1.15`,
          ],
          ["Top-5 borrowers", fmtPct(r.concentration.top5Share, 1, false), "share of market debt"],
        ].map(([k, v, s]) => (
          <div key={k} className="rounded-[16px] border border-line p-4">
            <div className="text-[12px] text-muted">{k}</div>
            <div className="t-num text-[22px] font-medium text-ink">{v}</div>
            <div className="t-num text-[12px] text-muted">{s}</div>
          </div>
        ))}
      </section>

      <section>
        <h2 className="mb-2 text-[16px] font-semibold text-ink">Checkpoints</h2>
        <p>
          Freeze since {et(r.checkpoints.freezeStart)}. T1 (feed resumes) {et(r.checkpoints.t1)}. T2
          (regular open) {et(r.checkpoints.t2)}.
        </p>
      </section>

      <section>
        <h2 className="mb-2 text-[16px] font-semibold text-ink">Shortfall by scenario</h2>
        <table className="w-full text-[13px]">
          <thead className="text-[11.5px] text-muted">
            <tr className="border-b border-line [&>th]:py-2 [&>th]:font-medium">
              <th className="text-left">Gap from frozen price</th>
              <th className="text-right">Liquidatable debt</th>
              <th className="text-right">Loans</th>
              <th className="text-right">Shortfall</th>
              <th className="text-right">Depth cover</th>
            </tr>
          </thead>
          <tbody>
            {r.scenarios.map((s) => (
              <tr key={s.gap} className="border-b border-line [&>td]:py-2">
                <td className="t-num text-ink">{fmtPct(s.gap, 0)}</td>
                <td className="t-num text-right">{fmtUsd(s.liquidatableDebtUsd, 0)}</td>
                <td className="t-num text-right">{s.liquidatableLoans}</td>
                <td className="t-num text-right">{fmtUsd(s.shortfallUsd, 0)}</td>
                <td className="t-num text-right">
                  {s.depthCover === null ? DASH : `${fmtNum(s.depthCover, 1)}×`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <h2 className="mb-2 text-[16px] font-semibold text-ink">Suggested temporary limits</h2>
        {r.suggestedLimits.length === 0 ? (
          <p>None: no stock&apos;s band low sits more than 1% under its frozen price.</p>
        ) : (
          <ul className="list-disc pl-5">
            {r.suggestedLimits.map((l) => (
              <li key={`${l.asset}${l.kind}`}>{l.text}</li>
            ))}
          </ul>
        )}
        <p className="mt-2">
          Stale-price borrowing: {fmtUsd(r.stalePriceBorrowing.drawnPastShadowLimitUsd, 0)} drawn
          past the shadow limit, {fmtUsd(r.stalePriceBorrowing.capacityOpenOnlyAtFrozenPriceUsd, 0)}{" "}
          of capacity open only at the frozen price, across {r.stalePriceBorrowing.wallets.length}{" "}
          wallets.
        </p>
      </section>

      <section>
        <h2 className="mb-2 text-[16px] font-semibold text-ink">Stocks</h2>
        <table className="w-full text-[13px]">
          <thead className="text-[11.5px] text-muted">
            <tr className="border-b border-line [&>th]:py-2 [&>th]:font-medium">
              <th className="text-left">Stock</th>
              <th className="text-right">Oracle</th>
              <th className="text-right">Shadow</th>
              <th className="text-right">Gap</th>
              <th className="text-center">Grade</th>
              <th className="text-right">Debt</th>
              <th className="text-right">Depth 2%</th>
            </tr>
          </thead>
          <tbody>
            {r.assets.map((a) => (
              <tr key={a.asset} className="border-b border-line [&>td]:py-2">
                <td className="font-semibold text-ink">{a.asset}</td>
                <td className="t-num text-right">{fmtUsd(a.oracle)}</td>
                <td className="t-num text-right">{fmtUsd(a.shadow)}</td>
                <td className="t-num text-right">{fmtPct(a.gap, 2)}</td>
                <td className="t-num text-center">{a.grade ?? DASH}</td>
                <td className="t-num text-right">{fmtCompactUsd(a.debtUsd)}</td>
                <td className="t-num text-right">{fmtCompactUsd(a.depth2pctUsd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <h2 className="mb-2 text-[16px] font-semibold text-ink">
          Top risks (lowest health at shadow)
        </h2>
        <table className="w-full text-[13px]">
          <thead className="text-[11.5px] text-muted">
            <tr className="border-b border-line [&>th]:py-2 [&>th]:font-medium">
              <th className="text-left">#</th>
              <th className="text-left">Loan</th>
              <th className="text-left">Collateral</th>
              <th className="text-right">Debt</th>
              <th className="text-right">H now</th>
              <th className="text-right">H shadow</th>
              <th className="text-right">H band low</th>
            </tr>
          </thead>
          <tbody>
            {r.topRisks.map((p) => (
              <tr key={p.loan} className="border-b border-line [&>td]:py-2">
                <td className="t-num">{p.rank}</td>
                <td className="t-num max-w-[220px] truncate" title={p.loan}>
                  {p.loan.slice(0, 10)}… <span className="text-muted">{p.market}</span>
                </td>
                <td>{p.collateral}</td>
                <td className="t-num text-right">{fmtUsd(p.debtUsd, 0)}</td>
                <td className="t-num text-right">{fmtNum(p.healthNow, 3)}</td>
                <td className="t-num text-right">{fmtNum(p.healthShadow, 3)}</td>
                <td className="t-num text-right">{fmtNum(p.healthBandLow, 3)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <h2 className="mb-2 text-[16px] font-semibold text-ink">Method</h2>
        <ul className="list-disc pl-5">
          {r.method.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
        <p className="mt-2 text-[12.5px] text-muted">Sources: {r.sources.join(" · ")}</p>
        <p className="mt-2 text-[12.5px] text-muted">{r.disclaimer}</p>
      </section>
    </article>
  );
}
