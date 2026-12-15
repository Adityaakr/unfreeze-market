import { SectionHead } from "@/components/app/screen";
import { CoinGeckoAttribution, NumberDrawer } from "@/components/risk";
import type { CalledShot } from "@/lib/calledshot/load";
import { cn } from "@/lib/cn";
import { DASH, fmtPct, fmtUsd } from "@/lib/format";
import { RECORD, recordProv, type RecordScore } from "@/lib/perp-record";
import type { Provenance } from "@/lib/provenance";
import { RECORDER_URL } from "@/lib/desk/recorder";
import { PASS_BAR, TRACK, scoreTonight, type TonightScore } from "@/lib/track";

/**
 * Track record: our price against Kamino's own first print on every weekend since July 2025, rebuilt
 * with the perps the live price uses (research/out/perp-record.json), then the live call, held out.
 * The example weekend is labelled as one and sits beside the outcome of every weekend.
 */
export function TrackRecord({ data }: { data: CalledShot }) {
  const { said1, preopen, cutoff } = RECORD;
  const tonight = data.recon ? scoreTonight(data.recon.summary.rows) : null;
  const cov = preopen.band95.coverage;
  return (
    <section className="mb-10" data-testid="track-record">
      <SectionHead
        title="Track record"
        description="Our price against Kamino's first print after the reopen, every weekend since July 2025."
        aside={<CoinGeckoAttribution />}
      />
      <div className="app-card grid gap-0 overflow-hidden md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <div className="flex flex-col gap-3 border-line p-5 max-md:border-b md:border-r md:p-6">
          <span className="text-[12px] text-muted">
            When our price moves 1% or more from Friday&apos;s
          </span>
          <NumberDrawer
            provenance={recordProv(said1, "Closer than Friday's price when ours says 1% or more")}
            className="t-num self-start text-[40px] leading-[44px] font-medium tracking-num text-ink"
          >
            {fmtPct(said1.closer, 0, false)}
          </NumberDrawer>
          <p className="text-[13px] leading-5 text-body">
            closer than Friday&apos;s price, on <span className="t-num">{said1.closerCount}</span>{" "}
            of <span className="t-num">{said1.n}</span> stock-weekends. Average miss{" "}
            <span className="t-num">{pct2(said1.meanErrorPct.ours)}</span> against{" "}
            <span className="t-num">{pct2(said1.meanErrorPct.frozen)}</span>.
          </p>
          <ul className="mt-1 flex flex-col gap-1.5 text-[12.5px] text-body">
            <Bar
              label={`All weekends ${fmtPct(preopen.closer, 0, false)} closer · bar ${fmtPct(PASS_BAR.beatRateMin, 0, false)}`}
              met={preopen.closer >= PASS_BAR.beatRateMin}
              testId="bar-beat"
            />
            <Bar
              label={`95% band held ${fmtPct(cov, 1, false)} · bar ${fmtPct(PASS_BAR.coverageMin, 0, false)}-${fmtPct(PASS_BAR.coverageMax, 0, false)}`}
              met={cov !== null && cov >= PASS_BAR.coverageMin && cov <= PASS_BAR.coverageMax}
              testId="bar-band"
            />
          </ul>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-[13px]" data-testid="track-table">
            <thead className="text-[11.5px] text-muted">
              <tr className="[&>th]:px-3 [&>th]:py-3 [&>th]:font-medium">
                <th className="pl-5! text-left">Price taken</th>
                <th className="text-right">Stock-weekends</th>
                <th className="text-right">Our miss</th>
                <th className="text-right">Friday&apos;s miss</th>
                <th className="text-right">Closer</th>
                <th className="pr-5! text-right">In 95% band</th>
              </tr>
            </thead>
            <tbody>
              <HistoryRow label="Our price moved 1%+" sub="Mon 09:00 ET" x={said1} />
              <HistoryRow label="Every weekend" sub="Mon 09:00 ET" x={preopen} />
              <HistoryRow label="Every weekend, early" sub="Sun 19:15 ET" x={cutoff} />
              <TonightRow s={tonight} asOf={data.recon?.asOf ?? null} />
            </tbody>
          </table>
          <p className="border-t border-line-2 px-5 py-3 text-[11.5px] leading-[18px] text-muted">
            Median miss. The first three rows are a backtest on weekends with perp history, its
            rules published before it ran. The last row is live. Bands use earlier weekends only.
          </p>
        </div>
      </div>
      <PastWeekends />
    </section>
  );
}

const day = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(`${iso}T00:00:00Z`));

/** Every weekend's outcome, then the strongest one stock by stock, marked as a picked example. */
function PastWeekends() {
  const { weekends, examples, loan } = RECORD;
  const ex = examples[0]!;
  const total = weekends.won + weekends.tied + weekends.lost;
  const prov: Provenance = {
    ...recordProv(RECORD.preopen, "Weekends won"),
    formula:
      "won = our price closer on more than half of that weekend's stocks, priced Mon 09:00 ET",
    inputs: [
      { name: "Won", value: String(weekends.won) },
      { name: "Tied", value: String(weekends.tied) },
      { name: "Lost", value: String(weekends.lost) },
    ],
  };
  return (
    <div
      className="mt-4 app-card grid gap-0 overflow-hidden md:grid-cols-2"
      data-testid="past-weekends"
    >
      <div className="flex min-w-0 flex-col gap-3 border-line p-5 max-md:border-b md:border-r md:p-6">
        <span className="text-[12px] text-muted">Weekends where we were closer on most stocks</span>
        <p className="text-[13px] leading-5 text-body">
          <NumberDrawer
            provenance={prov}
            className="t-num text-[28px] leading-8 font-medium tracking-num text-ink"
          >
            {`${weekends.won} of ${total}`}
          </NumberDrawer>
          <span className="ml-2">
            <span className="t-num">{weekends.tied}</span> tied,{" "}
            <span className="t-num">{weekends.lost}</span> lost
          </span>
        </p>
        <div
          className="flex h-20 items-end gap-px md:h-44"
          role="img"
          aria-label={`Share of stocks where our price was closer, for each of ${total} weekends`}
        >
          {weekends.table.map(([close, open, closer, stocks]) => (
            <span
              key={close}
              title={`${day(open)}: ${closer} of ${stocks} stocks closer`}
              className={cn(
                "min-w-0 flex-1 rounded-t-[2px]",
                closer * 2 > stocks ? "bg-primary" : "bg-line",
              )}
              style={{ height: `${Math.max(4, (closer / stocks) * 100)}%` }}
            />
          ))}
        </div>
        <p className="text-[11.5px] leading-[18px] text-muted">
          One bar per weekend, July 2025 to December 2026. Height is the share of stocks where our
          price was closer. Purple is more than half.
        </p>
        <p className="mt-auto border-t border-line-2 pt-3 text-[12.5px] leading-5 text-body">
          On 9 November 2026 Kamino liquidated a{" "}
          <span className="t-num">{fmtUsd(loan.debtUsd, 0)}</span> NVDAx loan at the open. Its
          frozen price still showed health{" "}
          <span className="t-num">{loan.lowestHealthAtFrozenPrice.toFixed(2)}</span>. Ours had it
          below 1 for the last{" "}
          <span className="t-num">{loan.belowOneUntilTheOpenSince.hoursBefore.toFixed(1)}</span>{" "}
          hours, rebuilt from that weekend&apos;s quotes.
        </p>
      </div>
      <div className="min-w-0">
        <div className="px-5 pt-5 md:px-6 md:pt-6">
          <span className="text-[12px] text-muted">
            Our best weekend, picked as an example · reopened {day(ex.open)}
          </span>
          <p className="mt-1 text-[15px] leading-6 text-ink">
            Closer on <span className="t-num font-medium">{`${ex.closer} of ${ex.stocks}`}</span>{" "}
            stocks
          </p>
        </div>
        <table className="mt-2 w-full text-[13px]" data-testid="example-weekend">
          <thead className="text-[11.5px] text-muted">
            <tr className="[&>th]:px-2 [&>th]:py-2 [&>th]:font-medium">
              <th className="pl-5! text-left md:pl-6!">Stock</th>
              <th className="text-right">Our price</th>
              <th className="text-right">Printed</th>
              <th className="text-right">Our miss</th>
              <th className="pr-5! text-right md:pr-6!">Friday&apos;s</th>
            </tr>
          </thead>
          <tbody>
            {[...ex.rows]
              .sort((a, b) => b.missPct.frozen - a.missPct.frozen)
              .map((r) => (
                <tr key={r.ticker} className="border-t border-line-2 [&>td]:px-2 [&>td]:py-1.5">
                  <td className="pl-5! font-medium text-ink md:pl-6!">{r.ticker}</td>
                  <td className="t-num text-right text-body">{fmtPct(r.calledMovePct / 100, 1)}</td>
                  <td className="t-num text-right text-body">
                    {fmtPct(r.printedMovePct / 100, 1)}
                  </td>
                  <td className="t-num text-right text-ink">{pct2(r.missPct.ours)}</td>
                  <td className="t-num pr-5! text-right text-body md:pr-6!">
                    {pct2(r.missPct.frozen)}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Bar({ label, met, testId }: { label: string; met: boolean; testId: string }) {
  return (
    <li className="flex items-center gap-2" data-testid={testId}>
      <span
        aria-hidden
        className="grid size-4 shrink-0 place-items-center rounded-full border border-line text-[10px] text-ink"
      >
        {met ? "✓" : "×"}
      </span>
      <span>
        {label} · <span className="font-medium text-ink">{met ? "met" : "missed"}</span>
      </span>
    </li>
  );
}

const pct2 = (v: number | null) => (v === null ? DASH : fmtPct(v / 100, 2, false));

function HistoryRow({ label, sub, x }: { label: string; sub: string; x: RecordScore }) {
  return (
    <tr className="border-t border-line [&>td]:px-3 [&>td]:py-3">
      <td className="pl-5!">
        <span className="block font-medium text-ink">{label}</span>
        <span className="block text-[11.5px] text-muted">{sub}</span>
      </td>
      <td className="t-num text-right text-body">{x.n}</td>
      <td className="text-right">
        <NumberDrawer provenance={recordProv(x, `${label}, ${sub}`)} className="t-num text-ink">
          {pct2(x.medianErrorPct.ours)}
        </NumberDrawer>
      </td>
      <td className="t-num text-right text-body">{pct2(x.medianErrorPct.frozen)}</td>
      <td className="t-num text-right text-ink">{fmtPct(x.closer, 0, false)}</td>
      <td className="t-num pr-5! text-right text-ink">{fmtPct(x.band95.coverage, 0, false)}</td>
    </tr>
  );
}

function TonightRow({ s, asOf }: { s: TonightScore | null; asOf: string | null }) {
  const printed = s !== null && s.printed > 0;
  const prov: Provenance | undefined = printed
    ? {
        label: "Latest call, live",
        formula:
          "Each called row that has printed: miss = |ln(first print / price)|; band = our price x exp(sigma x z at 2.5% and 97.5%) from past weekends (Jupiter Lend: pre-open errors; Kamino: cut-off errors)",
        inputs: [
          { name: "Rows printed", value: String(s.printed) },
          { name: "Median miss, ours", value: fmtPct(s.medianOurs, 2, false) },
          { name: "Median miss, Friday close", value: fmtPct(s.medianFrozen, 2, false) },
          { name: "Closer", value: `${s.closer} of ${s.printed}` },
          { name: "In 95% band", value: `${s.inBand} of ${s.banded}` },
        ],
        sources: [`${RECORDER_URL}/api/forecast/reconcile`, `${TRACK.dataset} (error history)`],
        asOf,
        note: "Never added to the history the bands come from. Kamino rows print at Monday's open.",
      }
    : undefined;
  return (
    <tr
      className="border-t border-line bg-surface-2/50 [&>td]:px-3 [&>td]:py-3"
      data-testid="track-tonight"
    >
      <td className="pl-5!">
        <span className="block font-medium text-ink">Latest call, live</span>
        <span className="block text-[11.5px] text-muted">Jupiter Lend and Kamino</span>
      </td>
      {printed ? (
        <>
          <td className="t-num text-right text-body">{s.printed}</td>
          <td className="text-right">
            <NumberDrawer provenance={prov} className="t-num text-ink">
              {fmtPct(s.medianOurs, 2, false)}
            </NumberDrawer>
          </td>
          <td className="t-num text-right text-body">{fmtPct(s.medianFrozen, 2, false)}</td>
          <td className="t-num text-right text-ink">{fmtPct(s.closer / s.printed, 0, false)}</td>
          <td className="t-num pr-5! text-right text-ink">
            {s.banded ? fmtPct(s.inBand / s.banded, 0, false) : DASH}
          </td>
        </>
      ) : (
        <td colSpan={5} className="pr-5! text-right text-[12.5px] text-muted">
          Scored at the first print
        </td>
      )}
    </tr>
  );
}
