import { SectionHead } from "@/components/app/screen";
import { CoinGeckoAttribution, NumberDrawer } from "@/components/risk";
import { AssetLogo } from "@/components/tokens/token-logo";
import type { KaminoCall } from "@/lib/calledshot/load";
import { istLabel, shortKey } from "@/lib/calledshot/text";
import { RECORDER_URL } from "@/lib/desk/recorder";
import { DASH, fmtPct, fmtUsd } from "@/lib/format";
import type { Provenance } from "@/lib/provenance";
import { band95, scoreTonight } from "@/lib/track";

const XSTOCKS = "5wJeMrUYECGq41fxRESKALVcHnNX26TAWy4W98yULsua";

/** One market per stock, the rule sealed in the file: Kamino xStocks where listed, else its own. */
const oncePerStock = <T extends { market: string }>(xs: readonly T[]): T | undefined =>
  xs.find((x) => x.market === XSTOCKS) ?? xs[0];

const etLabel = (iso: string) =>
  `${new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso))} ET`;

const RULE =
  "Kamino holds its price until the regular open, so it gets its own call 30 minutes before. The judge is Kamino's price at 10:00 ET, moved or not. Each stock counts once, and every result stays up.";

/** The second call of the weekend: Kamino only, locked at 09:00 ET and scored at 10:00 ET. */
export function KaminoCallSection({ call }: { call: KaminoCall }) {
  const f = call.forecast;
  const rows = (f?.file.stocks ?? []).flatMap((s) => {
    const o = oncePerStock(s.oracles);
    if (!o) return [];
    const r = call.recon?.summary.rows.find((x) => x.asset === s.asset && x.market === o.market);
    return [{ s, o, r }];
  });
  const score = scoreTonight(
    rows.flatMap((x) => (x.r ? [x.r] : [])),
    "preopen",
  );
  const scored = score.printed > 0;
  const prov: Provenance = {
    label: "The Kamino call, scored",
    formula:
      "miss = |ln(Kamino price at 10:00 ET / price)|\ncloser = our miss < the miss of the price Kamino held at the lock\n95% band = our price x exp(sigma x z at 2.5% and 97.5%), z from past weekends' pre-open errors",
    inputs: [
      { name: "Stocks scored", value: String(score.printed) },
      { name: "Median miss, ours", value: fmtPct(score.medianOurs, 2, false) },
      { name: "Median miss, held price", value: fmtPct(score.medianFrozen, 2, false) },
      { name: "In 95% band", value: `${score.inBand} of ${score.banded}` },
    ],
    sources: [
      `${RECORDER_URL}/api/forecast/reconcile?cutoff=${call.lockAt}`,
      "docs/called-shot.md",
    ],
    asOf: call.recon?.asOf ?? null,
  };
  return (
    <section className="mb-10" data-testid="kamino-call">
      <SectionHead
        title="The Kamino call"
        description={
          f
            ? `Locked ${etLabel(call.lockAt)}, ${istLabel(call.lockAt)}.`
            : `Locks ${etLabel(call.lockAt)}, ${istLabel(call.lockAt)}.`
        }
        aside={f ? <CoinGeckoAttribution /> : undefined}
      />
      <div className="app-card overflow-hidden">
        <div className="flex flex-col gap-2 px-5 py-4 text-[13px] leading-5 text-body md:px-6">
          {scored ? (
            <p className="text-[15px] leading-6 text-ink" data-testid="kamino-result">
              Closer than the held price on{" "}
              <NumberDrawer provenance={prov} className="t-num font-medium text-ink">
                {`${score.closer} of ${score.printed}`}
              </NumberDrawer>{" "}
              stocks. Median miss {fmtPct(score.medianOurs, 2, false)} against{" "}
              {fmtPct(score.medianFrozen, 2, false)}.
            </p>
          ) : (
            <p className="text-ink">Scored {etLabel(call.scoreAt)}.</p>
          )}
          <p className="max-w-[760px]">{RULE}</p>
          {f && (
            <p className="t-num text-[12px] text-muted" title={f.sha256}>
              sha256 {shortKey(f.sha256)}
              {f.raw && (
                <>
                  {" · "}
                  <a className="underline" href={f.raw}>
                    sealed file
                  </a>
                </>
              )}
            </p>
          )}
        </div>
        {rows.length > 0 && (
          <div className="overflow-x-auto border-t border-line">
            <table className="w-full text-[13px] sm:min-w-[560px]" data-testid="kamino-table">
              <thead className="text-[11.5px] text-muted">
                <tr className="[&>th]:px-3 [&>th]:py-3 [&>th]:font-medium">
                  <th className="pl-5! text-left">Stock</th>
                  <th className="text-right max-sm:hidden">Kamino at the lock</th>
                  <th className="text-right">Our call</th>
                  <th className="text-right max-sm:hidden">95% band</th>
                  <th className="text-right">10:00 ET</th>
                  <th className="pr-5! text-right">Miss</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ s, o, r }) => {
                  const grey = s.noCall !== null || s.forecast.grade === "C";
                  const b = grey ? null : band95(s.asset, Number(s.forecast.price), "preopen");
                  return (
                    <tr key={s.asset} className="border-t border-line [&>td]:px-3 [&>td]:py-2.5">
                      <td className="pl-5!">
                        <span className="flex items-center gap-2 font-semibold text-ink">
                          <AssetLogo asset={s.asset} size={22} />
                          {s.asset}
                        </span>
                      </td>
                      <td className="t-num text-right text-body max-sm:hidden">
                        {fmtUsd(Number(o.frozen))}
                      </td>
                      <td className="t-num text-right">
                        {grey ? (
                          <span className="text-grey-value">no call</span>
                        ) : (
                          <NumberDrawer
                            provenance={{
                              label: `${s.asset} Kamino call`,
                              formula:
                                "S = weighted median of per-share quotes (perps, tickers, Solana pools) at the lock",
                              inputs: [
                                { name: "Grade", value: s.forecast.grade },
                                { name: "Sources used", value: String(s.forecast.sources) },
                              ],
                              sources: [
                                `${RECORDER_URL}/api/quotes?asset=${s.asset}&minute=${s.forecast.minute ?? call.lockAt}`,
                                "@unfreeze/engine computeShadowPrice",
                              ],
                              asOf: s.forecast.minute ?? call.lockAt,
                              note: "Unfreeze's computation from CoinGecko data, not a CoinGecko field.",
                            }}
                            className="font-medium text-ink"
                          >
                            {fmtUsd(Number(s.forecast.price))}
                          </NumberDrawer>
                        )}
                      </td>
                      <td className="t-num text-right text-body max-sm:hidden">
                        {b ? `${fmtUsd(b.lo)} – ${fmtUsd(b.hi)}` : DASH}
                      </td>
                      <td className="t-num text-right text-ink">
                        {r?.print ? fmtUsd(Number(r.print)) : DASH}
                      </td>
                      <td className="t-num pr-5! text-right text-ink">
                        {r?.print && !grey ? (
                          <>
                            {fmtPct(Math.abs(Number(r.forecastError)), 2, false)}
                            <span className="block text-[11.5px] text-muted">
                              held {fmtPct(Math.abs(Number(r.frozenError)), 2, false)}
                            </span>
                          </>
                        ) : (
                          DASH
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
