import { NumberDrawer } from "@/components/risk/number-drawer";
import { fmtCompactUsd } from "@/lib/format";
import { measured, prov } from "@/lib/market";

const { loans } = measured;

/** Every on-chain lending market that takes a stock as collateral, largest first. One measure, one hue. */
export function LoanBook() {
  const max = Math.max(...loans.books.map((b) => b.debtUsd));
  return (
    <div
      className="overflow-x-auto rounded-card border border-line bg-white"
      data-testid="loan-book"
    >
      <table className="w-full border-collapse text-left text-[14px] md:min-w-[560px] md:text-[15px]">
        <thead>
          <tr className="text-[13px] text-muted">
            <th className="px-3 py-4 font-medium md:px-6">Lender</th>
            <th className="px-3 py-4 font-medium">Chain</th>
            <th className="px-3 md:w-[34%] py-4 font-medium">Borrowed</th>
            <th className="px-3 py-4 text-right font-medium md:px-6">Collateral</th>
          </tr>
        </thead>
        <tbody>
          {loans.books.map((b) => (
            <tr
              key={`${b.protocol}-${b.chain}`}
              className="border-t border-line"
              data-testid="loan-row"
            >
              <td className="px-3 py-3.5 font-medium text-ink md:px-6">{b.protocol}</td>
              <td className="px-3 py-3.5 text-body">{b.chain}</td>
              <td className="px-3 py-3.5">
                <span className="flex items-center gap-3">
                  <span className="t-num shrink-0 md:w-[64px] text-ink">
                    {fmtCompactUsd(b.debtUsd)}
                  </span>
                  <span className="hidden h-2 flex-1 md:block" aria-hidden>
                    <span
                      className="block h-full rounded-r-[4px] bg-primary"
                      style={{ width: `max(2px, ${(b.debtUsd / max) * 100}%)` }}
                    />
                  </span>
                </span>
              </td>
              <td className="t-num px-3 py-3.5 text-right text-ink md:px-6">
                {fmtCompactUsd(b.collateralUsd)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-line bg-off-white font-medium text-ink">
            <td className="px-3 py-4 md:px-6" colSpan={2}>
              All chains
            </td>
            <td className="t-num px-3 py-4">
              <NumberDrawer provenance={prov.debt}>{fmtCompactUsd(loans.debtUsd)}</NumberDrawer>
            </td>
            <td className="t-num px-3 py-4 text-right md:px-6">
              {fmtCompactUsd(loans.collateralUsd)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
