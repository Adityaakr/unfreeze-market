import type { Metadata } from "next";
import Link from "next/link";
import { Hero, SectionHead } from "@/components/app/screen";
import { KaminoCallSection } from "@/components/calledshot/kamino-call";
import { ReopenChart } from "@/components/calledshot/reopen-chart";
import { ProofRow } from "@/components/calledshot/proof";
import { CalledShotStatus } from "@/components/calledshot/status";
import { TrackRecord } from "@/components/calledshot/track-record";
import { CoinGeckoAttribution, NumberDrawer, RiskBadge, healthLevel } from "@/components/risk";
import { AssetLogo } from "@/components/tokens/token-logo";
import { loadCalledShot, type CalledShot, type PublicFile } from "@/lib/calledshot/load";
import { istLabel, istTime, postText, shortKey } from "@/lib/calledshot/text";
import { cn } from "@/lib/cn";
import { DASH, fmtPct, fmtUsd } from "@/lib/format";
import type { Provenance } from "@/lib/provenance";
import { RECORDER_URL } from "@/lib/desk/recorder";
import { band95 } from "@/lib/track";

export const metadata: Metadata = {
  title: "Called shot",
  description:
    "The price Solana's lending oracles will print at the reopen, frozen and hashed before it happens, then checked against the first print.",
};
export const dynamic = "force-dynamic";

const FEATURED = ["NVDA", "TSLA", "SPY", "QQQ"];

type Stock = PublicFile["stocks"][number];

function forecastProv(s: Stock, f: PublicFile): Provenance {
  const b = band95(
    s.asset,
    Number(s.forecast.price),
    lead(s)?.protocol === "jupiter" ? "preopen" : "cutoff",
  );
  return {
    label: `${s.asset} forecast (shadow price at the cut-off)`,
    formula:
      s.forecast.method === "engine"
        ? "S = weighted median of per-share quotes (perps, tickers, Solana pools)\n95% band = S x exp(sigma x z at 2.5% and 97.5%), z from past weekends' errors\nquote spread = weighted 10th-90th percentile of the quotes"
        : "recorder-v1 shadow (thin or treasury-model asset)",
    inputs: [
      { name: "Forecast", value: fmtUsd(Number(s.forecast.price)) },
      {
        name: "95% band",
        value: b ? `${fmtUsd(b.lo)} – ${fmtUsd(b.hi)}` : DASH,
        note: "where the print should land, from past weekends",
      },
      {
        name: "Quote spread",
        note: "how far venues disagree now, not a forecast range",
        value: `${fmtUsd(Number(s.forecast.bandLow))} – ${fmtUsd(Number(s.forecast.bandHigh))}`,
      },
      { name: "Grade", value: s.forecast.grade },
      { name: "Sources used", value: String(s.forecast.sources) },
      ...s.forecast.top.slice(0, 4).map((q) => ({
        name: `${q.source} ${shortKey(q.id)}`,
        value: fmtUsd(Number(q.price)),
        note: `weight $${Number(q.weightUsd).toLocaleString("en-US")}`,
      })),
    ],
    sources: [
      `${RECORDER_URL}/api/quotes?asset=${s.asset}&minute=${s.forecast.minute ?? f.cutoff}`,
      "CoinGecko /derivatives, /rwas/{id}/tickers, /onchain/networks/solana/pools/multi",
      "@unfreeze/engine computeShadowPrice",
    ],
    asOf: s.forecast.minute ?? f.cutoff,
    note: "The forecast is Unfreeze's computation from CoinGecko data, not a CoinGecko field.",
  };
}

function printProv(
  asset: string,
  marketName: string,
  print: string | null,
  at: string | null,
  frozen: string,
): Provenance {
  return {
    label: `${asset} first print on ${marketName}`,
    formula:
      "First recorder minute after the cut-off whose oracle price per share (raw / Scaled UI multiplier) differs from the frozen price",
    inputs: [
      { name: "Frozen", value: fmtUsd(Number(frozen)) },
      { name: "First print", value: print ? fmtUsd(Number(print)) : DASH },
    ],
    sources: [
      `${RECORDER_URL}/api/oracle?asset=${asset}`,
      "Kamino reserve accounts / Jupiter Lend vault oracle (Chainlink)",
    ],
    asOf: at,
  };
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ asset?: string }>;
}) {
  const sp = await searchParams;
  const asset =
    (sp.asset ?? "NVDA")
      .toUpperCase()
      .replace(/[^A-Z]/g, "")
      .slice(0, 8) || "NVDA";
  const data = await loadCalledShot(asset);
  const f = data.forecast;
  const file: PublicFile | null = f?.file ?? data.preview?.file ?? null;
  const sha = f?.sha256 ?? null;
  const times = f
    ? { cutoff: f.cutoff, t1: f.t1, revealAt: f.revealAt, t2: f.t2 }
    : {
        cutoff: data.next.cutoff,
        t1: data.next.t1,
        revealAt: data.next.revealAt,
        t2: data.next.t2,
      };
  const sum = data.recon?.summary ?? null;
  const reopened = Date.parse(data.now) >= Date.parse(times.t1);

  return (
    <>
      <Hero
        title="Called shot"
        art="replay"
        sub="We lock the price Solana's lending oracles will print, before they print it."
        howHref={null}
      >
        <CalledShotStatus
          times={{ ...times, nextFreeze: data.next.freezeStart }}
          locked={f !== null}
          sha={sha}
          result={
            sum
              ? {
                  ours: sum.medianAbsForecastError ? Number(sum.medianAbsForecastError) : null,
                  frozen: sum.medianAbsFrozenError ? Number(sum.medianAbsFrozenError) : null,
                  printed: sum.printed,
                }
              : null
          }
        />
      </Hero>

      {data.error && (
        <p className="mb-6 rounded-[14px] border border-line bg-surface-2 px-4 py-3 text-[13px] text-body">
          Some recorder data could not be read: {data.error}
        </p>
      )}

      <section className="mb-10">
        <SectionHead
          title="The call"
          description={
            f
              ? `Locked ${istLabel(f.cutoff)}.`
              : `Live until it locks at ${istLabel(times.cutoff)}.`
          }
          aside={<CoinGeckoAttribution />}
        />
        {file && (
          <div className="mb-4">
            <ProofRow
              sha={sha}
              cutoff={f?.cutoff ?? null}
              lockLabel={istLabel(times.cutoff)}
              memo={data.memo}
              xPost={data.xPost}
              post={file && sha ? postText(postStocks(file), sha, times.t1, times.revealAt) : null}
              raw={f?.raw ?? null}
            />
          </div>
        )}
        {file && file.stocks.length > 0 ? (
          <CallTable
            data={data}
            file={file}
            reopened={reopened}
            liveUntil={f ? null : istTime(times.cutoff)}
          />
        ) : (
          <p className="app-card p-5 text-[13px] text-muted">No forecast could be read.</p>
        )}
      </section>

      <section className="mb-10">
        <SectionHead
          title={reopened && f ? "The snap" : "Frozen oracle against our price"}
          description={
            reopened && f
              ? "Press play: the oracle holds Friday's price, then snaps onto ours."
              : "The oracle holds Friday's price; our price follows the market."
          }
          aside={
            <div className="flex flex-wrap gap-1.5">
              {FEATURED.concat(FEATURED.includes(asset) ? [] : [asset]).map((a) => (
                <Link
                  key={a}
                  href={`/app/called-shot?asset=${a}`}
                  scroll={false}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-pill border px-3 text-[13px] transition-colors",
                    a === asset
                      ? "border-primary bg-lilac-3 text-ink"
                      : "border-line text-body hover:bg-surface-2",
                  )}
                >
                  <AssetLogo asset={a} size={18} />
                  {a}
                </Link>
              ))}
            </div>
          }
        />
        <div className="app-card p-5 md:p-6">
          {data.timeline ? (
            <ReopenChart timeline={data.timeline} marks={chartMarks(data, asset)} />
          ) : (
            <p className="text-[13px] text-muted">
              No recorded minutes for {asset} in this window.
            </p>
          )}
        </div>
      </section>

      <KaminoCallSection call={data.kamino} />

      <TrackRecord data={data} />

      {file && <LoansSection data={data} file={file} />}

      <details className="group mb-4 app-card px-5 py-4">
        <summary className="cursor-pointer list-none text-[14px] font-medium text-ink">
          Verify the hash <span className="text-muted group-open:hidden">↓</span>
        </summary>
        <pre className="t-num mt-3 overflow-x-auto text-[12.5px] leading-5 text-body">
          {`curl -s '${RECORDER_URL}/api/forecast' | jq '{cutoff, sha256, revealed}'
curl -s '${RECORDER_URL}/api/forecast/raw?cutoff=${f?.cutoff ?? "<cutoff>"}' | shasum -a 256
curl -s '${RECORDER_URL}/api/forecast/reconcile' | jq '.summary'`}
        </pre>
        <p className="mt-2 text-[12px] text-muted">
          SHA-256 over the canonical JSON (keys sorted, no whitespace). The file opens{" "}
          {istLabel(times.revealAt)}.
        </p>
      </details>
    </>
  );
}

function postStocks(file: PublicFile) {
  return file.stocks.map((s) => ({
    asset: s.asset,
    price: s.forecast.price,
    grade: s.forecast.grade,
    noCall: s.noCall,
    jupiterFrozen: s.oracles.find((o) => o.protocol === "jupiter")?.frozen ?? null,
  }));
}

function chartMarks(data: CalledShot, asset: string) {
  const f = data.forecast;
  const s = (f?.file ?? data.preview?.file)?.stocks.find((x) => x.asset === asset);
  const prints: Record<string, number> = {};
  for (const p of data.recon?.prints ?? [])
    if (p.asset === asset) prints[`${p.protocol}:${p.market}`] = Date.parse(p.at);
  return {
    cutoff: f ? Date.parse(f.cutoff) : null,
    t1: f ? Date.parse(f.t1) : null,
    forecast:
      f && s && !s.noCall
        ? {
            price: Number(s.forecast.price),
            low: Number(s.forecast.bandLow),
            high: Number(s.forecast.bandHigh),
          }
        : null,
    prints,
  };
}

/** The oracle that prints first for a stock: Jupiter Lend at T1 if it lends on it, else Kamino. */
function lead(s: Stock) {
  return s.oracles.find((o) => o.protocol === "jupiter") ?? s.oracles[0] ?? null;
}

function Change({ v }: { v: number | null }) {
  if (v === null || !Number.isFinite(v)) return <span className="text-muted">{DASH}</span>;
  return (
    <span className="t-num inline-flex items-center gap-1 text-ink">
      <span aria-hidden className="text-[11px] text-muted">
        {v > 0 ? "▲" : v < 0 ? "▼" : "•"}
      </span>
      {fmtPct(Math.abs(v), 2, false)}
      <span className="sr-only">{v > 0 ? "up" : v < 0 ? "down" : "flat"}</span>
    </span>
  );
}

/**
 * One row per stock: frozen oracle, our call, the change between them. Once a market has printed
 * the row adds the first print and how far each price missed it.
 */
function CallTable({
  data,
  file,
  reopened,
  liveUntil,
}: {
  data: CalledShot;
  file: PublicFile;
  reopened: boolean;
  /** IST time the live call locks at, until it has. */
  liveUntil: string | null;
}) {
  const rows = data.recon?.summary.rows ?? [];
  const printed = reopened && rows.some((r) => r.print !== null);
  return (
    <div className="app-card overflow-hidden" data-testid="call-table">
      <table className="w-full table-fixed text-[13px] max-sm:text-[12.5px]">
        <thead className="text-[11.5px] text-muted">
          <tr className="[&>th]:px-2 [&>th]:py-3 [&>th]:font-medium sm:[&>th]:px-3 md:[&>th]:px-4">
            <th className="w-[34%] pl-4! text-left md:pl-5!">Stock</th>
            <th className={cn("text-right", printed && "max-sm:hidden")}>Frozen oracle</th>
            <th className="text-right">
              Our call
              {liveUntil && (
                <span className="block text-[10.5px] font-normal text-primary-2">
                  live · locks {liveUntil}
                </span>
              )}
            </th>
            {printed ? (
              <>
                <th className="text-right">First print</th>
                <th className="pr-4! text-right md:pr-5!">Miss</th>
              </>
            ) : (
              <th className="pr-4! text-right md:pr-5!">Change</th>
            )}
          </tr>
        </thead>
        <tbody>
          {file.stocks.map((s) => {
            const o = lead(s);
            const grey = s.noCall !== null || s.forecast.grade === "C";
            const r = o
              ? rows.find(
                  (x) => x.asset === s.asset && x.protocol === o.protocol && x.market === o.market,
                )
              : undefined;
            const step = o && !grey ? Number(s.forecast.price) / Number(o.frozen) - 1 : null;
            return (
              <tr
                key={s.asset}
                data-testid="call-row"
                className="border-t border-line align-middle [&>td]:px-2 [&>td]:py-3 sm:[&>td]:px-3 md:[&>td]:px-4"
              >
                <td className="pl-4! md:pl-5!">
                  <span className="flex min-w-0 items-center gap-2">
                    <AssetLogo asset={s.asset} size={26} />
                    <span className="min-w-0">
                      <span className="block font-semibold text-ink">{s.asset}</span>
                      <span className="block truncate text-[11.5px] text-muted">
                        {o
                          ? `${o.protocol === "jupiter" ? "Jupiter" : "Kamino"} · ${o.printsAt}`
                          : DASH}
                      </span>
                    </span>
                  </span>
                </td>
                <td className={cn("t-num text-right text-body", printed && "max-sm:hidden")}>
                  {o ? fmtUsd(Number(o.frozen)) : DASH}
                </td>
                <td className="text-right">
                  {grey ? (
                    <span className="text-grey-value" title={s.noCall ?? "grade C"}>
                      no call
                    </span>
                  ) : (
                    <NumberDrawer
                      provenance={forecastProv(s, file)}
                      className="t-num font-medium text-ink"
                    >
                      {fmtUsd(Number(s.forecast.price))}
                    </NumberDrawer>
                  )}
                </td>
                {printed ? (
                  <>
                    <td className="t-num text-right text-ink">
                      {r?.print && o ? (
                        <NumberDrawer
                          provenance={printProv(
                            s.asset,
                            o.marketName,
                            r.print,
                            r.printAt,
                            o.frozen,
                          )}
                        >
                          {fmtUsd(Number(r.print))}
                        </NumberDrawer>
                      ) : (
                        <span className="text-muted">
                          {o?.printsAt === "T2" ? "Mon" : "not yet"}
                        </span>
                      )}
                    </td>
                    <td className="pr-4! text-right md:pr-5!">
                      {r?.print && !grey ? (
                        <span className="flex flex-col items-end">
                          <span className="t-num text-ink">
                            {fmtPct(Math.abs(Number(r.forecastError)), 2, false)}
                          </span>
                          <span className="t-num text-[11.5px] text-muted">
                            frozen {fmtPct(Math.abs(Number(r.frozenError)), 2, false)}
                          </span>
                        </span>
                      ) : (
                        <span className="text-muted">{DASH}</span>
                      )}
                    </td>
                  </>
                ) : (
                  <td className="pr-4! text-right md:pr-5!">
                    <Change v={step} />
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Count({ n, label, debt }: { n: number; label: string; debt: string }) {
  return (
    <span className="flex items-baseline gap-2">
      <span className="t-num text-[22px] leading-7 font-medium text-ink">{n}</span>
      <span className="text-[13px] text-body">
        {label} <span className="t-num text-muted">· {fmtUsd(Number(debt), 0)}</span>
      </span>
    </span>
  );
}

function LoansSection({ data, file }: { data: CalledShot; file: PublicFile }) {
  const s = file.loanSummary;
  const out = data.recon?.loans ?? null;
  const rows = file.loans ?? null;
  return (
    <section className="mb-10">
      <SectionHead
        title="Loans it flags"
        description={`Healthy at the frozen price, below health 1.15 at our call. ${s.loansRead.toLocaleString("en-US")} loans read.`}
      />
      {!rows ? (
        <div
          className="app-card flex flex-wrap items-center gap-x-8 gap-y-3 px-5 py-4"
          data-testid="loans-sealed"
        >
          <Count n={s.liquidatable} label="below health 1" debt={s.debtLiquidatableUsd} />
          <Count n={s.watch} label="on the watch list" debt={s.debtWatchUsd} />
          <span className="text-[13px] text-muted md:ml-auto">
            Sealed in the hash · out{" "}
            {data.forecast ? istLabel(data.forecast.revealAt) : istLabel(data.next.revealAt)}
          </span>
        </div>
      ) : rows.length === 0 ? (
        <p className="app-card p-5 text-[13px] text-muted">
          The forecast flagged no loan this weekend.
        </p>
      ) : (
        <>
          <ul className="flex flex-col gap-3 lg:hidden" data-testid="loan-cards">
            {rows.map((l) => {
              const o = out?.find((x) => x.account === l.account);
              const hF = Number(l.healthForecast);
              const hP = o?.healthAtPrint ? Number(o.healthAtPrint) : null;
              return (
                <li key={l.account} className="app-card flex flex-col gap-2 p-4 text-[12px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="t-num text-[13px] text-ink">
                      {shortKey(l.owner ?? l.account)}{" "}
                      <span className="text-muted">{l.stocks.join(", ")}</span>
                    </span>
                    <span className="t-num text-body">{fmtUsd(Number(l.debtUsd))}</span>
                  </div>
                  <div className="text-body">
                    {l.marketName} <span className="text-muted">· {l.printsAt}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <span>
                      <span className="block text-muted">Frozen</span>
                      <span className="t-num text-ink">{Number(l.healthNow).toFixed(3)}</span>
                    </span>
                    <span>
                      <span className="block text-muted">Our call</span>
                      <span className="t-num text-ink">{hF.toFixed(3)}</span>{" "}
                      {healthLevel(hF) && <RiskBadge level={healthLevel(hF)!} />}
                    </span>
                    <span>
                      <span className="block text-muted">At the print</span>
                      {hP === null ? (
                        <span className="text-muted">not yet</span>
                      ) : (
                        <>
                          <span className="t-num text-ink">{hP.toFixed(3)}</span>{" "}
                          {healthLevel(hP) && <RiskBadge level={healthLevel(hP)!} />}
                        </>
                      )}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="app-card hidden overflow-x-auto lg:block">
            <table className="w-full min-w-[760px] text-[13px]">
              <thead>
                <tr className="border-b border-line text-left text-[11.5px] text-muted">
                  <th className="px-4 py-3 font-medium">Loan</th>
                  <th className="px-3 py-3 font-medium">Market</th>
                  <th className="px-3 py-3 text-right font-medium">Debt</th>
                  <th className="px-3 py-3 text-right font-medium">Health, frozen</th>
                  <th className="px-3 py-3 text-right font-medium">At our call</th>
                  <th className="px-4 py-3 text-right font-medium">At the print</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((l) => {
                  const o = out?.find((x) => x.account === l.account);
                  const hF = Number(l.healthForecast);
                  const hP = o?.healthAtPrint ? Number(o.healthAtPrint) : null;
                  return (
                    <tr
                      key={l.account}
                      className="border-b border-line-2 last:border-0 hover:bg-surface-2/60"
                    >
                      <td className="t-num px-4 py-2.5 text-ink">
                        {l.owner ? (
                          <Link
                            className="hover:underline"
                            href={`/app/position?wallet=${l.owner}`}
                          >
                            {shortKey(l.owner)}
                          </Link>
                        ) : (
                          shortKey(l.account)
                        )}
                        <span className="ml-2 text-muted">{l.stocks.join(", ")}</span>
                      </td>
                      <td className="px-3 py-2.5 text-body">
                        {l.marketName} <span className="text-muted">· {l.printsAt}</span>
                      </td>
                      <td className="t-num px-3 py-2.5 text-right text-body">
                        {fmtUsd(Number(l.debtUsd))}
                      </td>
                      <td className="t-num px-3 py-2.5 text-right text-body">
                        {Number(l.healthNow).toFixed(3)}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <span className="t-num mr-2 text-ink">{hF.toFixed(3)}</span>
                        {healthLevel(hF) && <RiskBadge level={healthLevel(hF)!} />}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {hP === null ? (
                          <span className="text-muted">market not printed</span>
                        ) : (
                          <>
                            <span className="t-num mr-2 text-ink">{hP.toFixed(3)}</span>
                            {healthLevel(hP) && <RiskBadge level={healthLevel(hP)!} />}
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
