import { ScreenPanel } from "@/components/app/screen";
import { CoinGeckoAttribution, NumberDrawer } from "@/components/risk";
import type { DeskRow } from "@/lib/desk/types";
import { DASH, fmtPct, fmtUsd } from "@/lib/format";
import type { Provenance } from "@/lib/provenance";
import { TRACK, safeLtvRows, stockRecord, trackMarketName } from "@/lib/track";

/**
 * Weekend-safe LTV per lending market for one stock: the highest LTV at the frozen price that stays
 * under liquidation if the reopen prints at the low edge of the shadow price's 95% band; with its
 * record over past weekends and the liquidations it would have avoided (docs/track-record.md).
 */
export function SafeLtvPanel({ asset, row }: { asset: string; row: DeskRow | null }) {
  const oracles: Record<string, number | null> = {};
  for (const m of row?.markets ?? []) {
    const name = trackMarketName(m.protocol, m.market);
    if (name) oracles[name] = m.oracle;
  }
  const rows = safeLtvRows(
    asset,
    row?.shadow ?? null,
    oracles,
    row?.grade ?? null,
    row?.oracle ?? null,
  );
  if (!rows.length) return null;
  const rec = stockRecord(asset);
  const avoided = TRACK.loans.filter(
    (l) => asset === "NVDA" && l.liquidatableAtPrint.avoidedLoans > 0,
  );
  const recordProv: Provenance | undefined = rec
    ? {
        label: `${asset} weekend-safe LTV over past weekends`,
        formula:
          "breached = weekends where the first print fell below the 95% band low (a loan at the safe LTV would have crossed liquidation)",
        inputs: [
          { name: "Weekends scored", value: String(rec.ltv.weekends) },
          { name: "Breached", value: String(rec.ltv.safeLtvBreached) },
          {
            name: "Median safe LTV",
            value: fmtPct(rec.ltv.safeLtvMedian, 1, false),
            note: "Kamino xStocks",
          },
          { name: "Lowest safe LTV", value: fmtPct(rec.ltv.safeLtvMin, 1, false) },
        ],
        sources: [`${TRACK.dataset} (${TRACK.script})`, "docs/track-record.md"],
        asOf: TRACK.generatedAt,
      }
    : undefined;
  return (
    <ScreenPanel title="Weekend-safe LTV" aside={<CoinGeckoAttribution />}>
      <div data-testid="safe-ltv">
        <table className="w-full text-[13px]">
          <thead className="text-[11.5px] text-muted">
            <tr className="[&>th]:py-2 [&>th]:font-medium">
              <th className="text-left">Market</th>
              <th className="text-right">Max LTV</th>
              <th className="text-right">Liquidation</th>
              <th className="text-right">Safe now</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.market} className="border-t border-line-2 [&>td]:py-2.5">
                <td className="text-body">{r.market.replace(/ Market$/, "")}</td>
                <td className="t-num text-right text-body">{fmtPct(r.maxLtv, 0, false)}</td>
                <td className="t-num text-right text-body">{fmtPct(r.liqLtv, 0, false)}</td>
                <td className="text-right">
                  <NumberDrawer
                    provenance={r.prov}
                    className={
                      r.safeLtv === null ? "t-num text-grey-value" : "t-num font-medium text-ink"
                    }
                  >
                    {r.safeLtv === null ? DASH : fmtPct(r.safeLtv, 1, false)}
                  </NumberDrawer>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rec && (
          <p className="mt-3 border-t border-line-2 pt-3 text-[12.5px] leading-5 text-body">
            Past weekends: a loan at the safe LTV would have crossed liquidation on{" "}
            <NumberDrawer provenance={recordProv} className="t-num text-ink">
              {rec.ltv.safeLtvBreached} of {rec.ltv.weekends}
            </NumberDrawer>
            .
            {avoided.map((l) => (
              <span key={`${l.weekend}-${l.market}`}>
                {" "}
                {l.label}: kept {l.liquidatableAtPrint.avoidedLoans} recorded loan
                {l.liquidatableAtPrint.avoidedLoans === 1 ? "" : "s"} (
                {fmtUsd(l.liquidatableAtPrint.avoidedDebtUsd, 0)} debt) out of liquidation; bad debt
                on record {fmtUsd(l.badDebtAtPrintUsd, 0)}.
              </span>
            ))}
          </p>
        )}
      </div>
    </ScreenPanel>
  );
}
