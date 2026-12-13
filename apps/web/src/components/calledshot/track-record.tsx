import { SectionHead } from "@/components/app/screen";
import { CoinGeckoAttribution, NumberDrawer } from "@/components/risk";
import type { CalledShot } from "@/lib/calledshot/load";
import { DASH, fmtPct } from "@/lib/format";
import type { Provenance } from "@/lib/provenance";
import { RECORDER_URL } from "@/lib/desk/recorder";
import {
  PASS_BAR,
  TRACK,
  horizonProv,
  scoreTonight,
  type HorizonSummary,
  type TonightScore,
} from "@/lib/track";

/**
 * Track record: our price against each oracle's own first print after the reopen, on every
 * weekend since July 2025 (research/out/track-record.json), and this weekend held out (scored live
 * from the reconciliation the page already loaded). One headline figure and one small table.
 */
export function TrackRecord({ data }: { data: CalledShot }) {
  const cut = TRACK.headline.cutoff;
  const pre = TRACK.headline.preopen;
  const tonight = data.recon ? scoreTonight(data.recon.summary.rows) : null;
  const beatMet = cut.verdict.beatPass === true;
  const bandMet = cut.verdict.coveragePass === true;
  return (
    <section className="mb-10" data-testid="track-record">
      <SectionHead
        title="Track record"
        description={`Our price against each oracle's first print after the reopen, every weekend since July 2025. ${TRACK.market}.`}
        aside={<CoinGeckoAttribution />}
      />
      <div className="app-card grid gap-0 overflow-hidden md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <div className="flex flex-col gap-3 border-line p-5 max-md:border-b md:border-r md:p-6">
          <span className="text-[12px] text-muted">Closer than Friday&apos;s close</span>
          <NumberDrawer
            provenance={horizonProv("cutoff", "Shadow closer than the Friday close")}
            className="t-num self-start text-[40px] leading-[44px] font-medium tracking-[-0.03em] text-ink"
          >
            {fmtPct(cut.beatsFridayClose, 0, false)}
          </NumberDrawer>
          <p className="text-[13px] leading-5 text-body">
            of <span className="t-num">{cut.n}</span> stock-weekends, with the price locked before
            the reopen.
          </p>
          <ul className="mt-1 flex flex-col gap-1.5 text-[12.5px] text-body">
            <Bar
              label={`Bar ${fmtPct(PASS_BAR.beatRateMin, 0, false)} closer`}
              met={beatMet}
              testId="bar-beat"
            />
            <Bar
              label={`95% band held ${fmtPct(cut.band95.coverage, 1, false)} · bar ${fmtPct(PASS_BAR.coverageMin, 0, false)}-${fmtPct(PASS_BAR.coverageMax, 0, false)}`}
              met={bandMet}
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
                <th className="text-right">Friday close miss</th>
                <th className="text-right">Closer</th>
                <th className="pr-5! text-right">In 95% band</th>
              </tr>
            </thead>
            <tbody>
              <HistoryRow
                label="At the lock"
                sub="Sun 19:15 ET"
                x={cut}
                prov={horizonProv("cutoff", "Track record")}
              />
              <HistoryRow
                label="Before the open"
                sub="Mon 09:00 ET"
                x={pre}
                prov={horizonProv("preopen", "Track record")}
              />
              <TonightRow s={tonight} asOf={data.recon?.asOf ?? null} />
            </tbody>
          </table>
          <p className="border-t border-line-2 px-5 py-3 text-[11.5px] leading-[18px] text-muted">
            Median miss against the oracle&apos;s first print. Bands from earlier weekends only.
            History is token markets; perps join from this weekend.
          </p>
        </div>
      </div>
    </section>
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

function HistoryRow({
  label,
  sub,
  x,
  prov,
}: {
  label: string;
  sub: string;
  x: HorizonSummary;
  prov: Provenance;
}) {
  return (
    <tr className="border-t border-line [&>td]:px-3 [&>td]:py-3">
      <td className="pl-5!">
        <span className="block font-medium text-ink">{label}</span>
        <span className="block text-[11.5px] text-muted">{sub}</span>
      </td>
      <td className="t-num text-right text-body">{x.n}</td>
      <td className="text-right">
        <NumberDrawer provenance={prov} className="t-num text-ink">
          {pct2(x.medianAbsErrorPct.shadow)}
        </NumberDrawer>
      </td>
      <td className="t-num text-right text-body">{pct2(x.medianAbsErrorPct.fridayClose)}</td>
      <td className="t-num text-right text-ink">{fmtPct(x.beatsFridayClose, 0, false)}</td>
      <td className="t-num pr-5! text-right text-ink">{fmtPct(x.band95.coverage, 0, false)}</td>
    </tr>
  );
}

function TonightRow({ s, asOf }: { s: TonightScore | null; asOf: string | null }) {
  const printed = s !== null && s.printed > 0;
  const prov: Provenance | undefined = printed
    ? {
        label: "This weekend, held out",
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
        <span className="block font-medium text-ink">This weekend</span>
        <span className="block text-[11.5px] text-muted">held out</span>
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
