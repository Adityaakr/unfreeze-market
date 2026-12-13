import type { Metadata } from "next";
import Link from "next/link";
import { Hero, SectionHead } from "@/components/app/screen";
import { Countdown, type Milestone } from "@/components/calledshot/countdown";
import { ReopenChart } from "@/components/calledshot/reopen-chart";
import { CopyButton, StampForecast } from "@/components/calledshot/stamp";
import { CoinGeckoAttribution, NumberDrawer, RiskBadge, healthLevel } from "@/components/risk";
import { AssetLogo } from "@/components/tokens/token-logo";
import { Pill } from "@/components/ui/pill";
import { SolanaWalletProvider } from "@/components/wallet/wallet-provider";
import { loadCalledShot, type CalledShot, type PublicFile } from "@/lib/calledshot/load";
import { etLabel, istLabel, postText, shortKey } from "@/lib/calledshot/text";
import { cn } from "@/lib/cn";
import { DASH, fmtPct, fmtUsd } from "@/lib/format";
import type { Provenance } from "@/lib/provenance";
import { RECORDER_URL } from "@/lib/desk/recorder";

export const metadata: Metadata = {
  title: "Called shot",
  description:
    "The price Solana's lending oracles will print at the reopen, frozen and hashed before it happens, then checked against the first print.",
};
export const dynamic = "force-dynamic";

const FEATURED = ["NVDA", "TSLA", "SPY", "QQQ"];

type Stock = PublicFile["stocks"][number];

function forecastProv(s: Stock, f: PublicFile): Provenance {
  return {
    label: `${s.asset} forecast (shadow price at the cut-off)`,
    formula:
      s.forecast.method === "engine"
        ? "S = weighted median of per-share quotes (perps, tickers, Solana pools), band = weighted 10th-90th percentile"
        : "recorder-v1 shadow (thin or treasury-model asset)",
    inputs: [
      { name: "Forecast", value: fmtUsd(Number(s.forecast.price)) },
      {
        name: "Band",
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
  const sha = f?.sha256 ?? data.preview?.sha256 ?? null;

  const milestones: Milestone[] = [
    { label: "Forecast freezes in", at: data.next.cutoff },
    { label: "Oracles reopen in", at: data.next.t1 },
    { label: "Kamino reopens in", at: data.next.t2 },
  ];
  // After this weekend's T2 the engine's next window is next weekend: count to its freeze.
  if (f && Date.parse(f.t2) < Date.parse(data.now))
    milestones.unshift({ label: "Next freeze in", at: data.next.freezeStart });

  const reopened = f ? Date.parse(data.now) >= Date.parse(f.t1) : false;
  const headline = !f
    ? "Tonight we publish the price the oracles are about to print."
    : reopened
      ? "We called the reopen price before the oracles printed it."
      : "The forecast is frozen and hashed. The oracles have not printed yet.";

  return (
    <>
      <Hero
        title="Called shot"
        art="replay"
        headline={headline}
        sub={
          <>
            Lending markets hold Friday&apos;s price over the weekend. At{" "}
            {f ? istLabel(f.cutoff) : "the cut-off"} Unfreeze freezes its shadow price for every
            stock as the forecast of each oracle&apos;s first print, hashes the file and stamps the
            hash on Solana. Then the reopen happens on this timeline.
          </>
        }
        aside={<Countdown milestones={milestones} />}
        howHref={null}
      />

      {data.error && (
        <p className="mb-6 rounded-[14px] border border-line bg-surface-2 px-4 py-3 text-[13px] text-body">
          Some recorder data could not be read: {data.error}
        </p>
      )}

      {/* The call */}
      <section className="mb-10">
        <SectionHead
          title={data.kind === "preview" ? "The call, as it stands now" : "The call"}
          description={
            data.kind === "preview"
              ? `This is what the forecast file would hold if it froze now. The official one freezes at ${istLabel(data.next.cutoff)} (${etLabel(data.next.cutoff)}).`
              : `Frozen at ${istLabel(f!.cutoff)} from the recorder's data for that minute, stored by the recorder and never rewritten.`
          }
          aside={<CoinGeckoAttribution />}
        />
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <div className="app-card flex min-w-0 flex-col gap-4 p-5 md:p-6">
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone={data.kind === "preview" ? "muted" : "accent"}>
                {data.kind === "preview"
                  ? "Preview, not stamped"
                  : f!.revealed
                    ? "Revealed"
                    : "Sealed"}
              </Pill>
              {data.memo && (
                <Pill tone={data.memo.verified ? "accent" : "muted"}>
                  {data.memo.verified ? "Hash verified on chain" : "Memo not verified yet"}
                </Pill>
              )}
              {f && (
                <span className="t-num text-[12px] text-muted">stored {istLabel(f.createdAt)}</span>
              )}
            </div>
            <div>
              <div className="mb-1.5 text-[12px] text-muted">SHA-256 of the forecast file</div>
              <div className="flex items-start gap-2">
                <code
                  className="t-num min-w-0 flex-1 rounded-[12px] bg-surface-2 px-3 py-2.5 text-[13px] leading-5 break-all text-ink"
                  data-testid="forecast-hash"
                >
                  {sha ?? DASH}
                </code>
                {sha && <CopyButton text={sha} />}
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-[13px] sm:grid-cols-4">
              <Fact k="Cut-off" v={file ? etLabel(file.cutoff) : DASH} />
              <Fact k="Reopen (T1)" v={file ? etLabel(file.window.t1) : DASH} />
              <Fact
                k="Stocks called"
                v={file ? String(file.stocks.filter((s) => !s.noCall).length) : DASH}
              />
              <Fact
                k="Loans in the sealed table"
                v={file ? String(file.loanSummary.liquidatable + file.loanSummary.watch) : DASH}
              />
            </dl>
            <div className="flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
              {data.memo && (
                <a
                  className="text-primary-2 hover:underline"
                  href={`https://solscan.io/tx/${data.memo.tx}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Memo transaction ↗
                </a>
              )}
              {data.xPost && (
                <a
                  className="text-primary-2 hover:underline"
                  href={data.xPost}
                  target="_blank"
                  rel="noreferrer"
                >
                  The post on X ↗
                </a>
              )}
              {f?.raw && (
                <a
                  className="text-primary-2 hover:underline"
                  href={f.raw}
                  target="_blank"
                  rel="noreferrer"
                >
                  The hashed file ↗
                </a>
              )}
              <a
                className="text-primary-2 hover:underline"
                href={`${RECORDER_URL}/api/forecast`}
                target="_blank"
                rel="noreferrer"
              >
                Recorder API ↗
              </a>
            </div>
          </div>

          <div className="app-card flex min-w-0 flex-col gap-4 p-5 md:p-6">
            <div className="text-[15px] font-semibold text-ink">Stamp it before the reopen</div>
            {f && sha ? (
              <SolanaWalletProvider>
                <StampForecast sha256={sha} cutoff={f.cutoff} stamped={data.memo?.tx ?? null} />
              </SolanaWalletProvider>
            ) : (
              <p className="text-[13px] leading-5 text-muted">
                The Stamp button appears once the recorder has frozen the forecast at{" "}
                {istLabel(data.next.cutoff)}.
              </p>
            )}
            {file && sha && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] text-muted">Post text (no wallets in it)</span>
                  <CopyButton
                    text={postText(postStocks(file), sha, file.window.t1)}
                    label="Copy post"
                  />
                </div>
                <pre className="t-num max-h-[180px] overflow-auto rounded-[12px] bg-surface-2 p-3 text-[12px] leading-[18px] whitespace-pre-wrap text-body">
                  {postText(postStocks(file), sha, file.window.t1)}
                </pre>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* The reopen */}
      <section className="mb-10">
        <SectionHead
          title={f ? "The reopen, minute by minute" : "The last six hours"}
          description="Shadow price and band (Unfreeze, from CoinGecko data) against each lending market's oracle, per share. Press play: the oracle holds Friday's price, then snaps onto the market at the reopen."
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

      {/* Forecast vs print */}
      {file && <ForecastTable data={data} file={file} />}

      {/* Loans */}
      {file && <LoansSection data={data} file={file} />}

      {/* Verify */}
      <section className="mb-4">
        <SectionHead
          title="Check it yourself"
          description="The hash is over the canonical JSON (keys sorted, no whitespace, UTF-8). Anyone can recompute it once the file is revealed."
        />
        <pre className="t-num app-card overflow-x-auto p-4 text-[12.5px] leading-5 text-body">
          {`curl -s '${RECORDER_URL}/api/forecast' | jq '{cutoff, sha256, revealed}'
curl -s '${RECORDER_URL}/api/forecast/raw?cutoff=${f?.cutoff ?? "<cutoff>"}' | shasum -a 256
curl -s '${RECORDER_URL}/api/forecast/reconcile' | jq '.summary'
node research/scripts/forecast.ts verify   # writes research/out/forecast-<date>.json`}
        </pre>
      </section>
    </>
  );
}

function Fact({ k, v }: { k: string; v: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] text-muted">{k}</dt>
      <dd className="t-num truncate text-[14px] text-ink">{v}</dd>
    </div>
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

function ForecastTable({ data, file }: { data: CalledShot; file: PublicFile }) {
  const rows = data.recon?.summary.rows ?? [];
  const sum = data.recon?.summary ?? null;
  const pct = (v: string | null) => (v === null ? DASH : fmtPct(Number(v)));
  return (
    <section className="mb-10">
      <SectionHead
        title="Forecast against the first print"
        description="Each stock against each market that lends on it. Jupiter Lend prints at the reopen (T1); Kamino held its price to the Monday open (T2) in every replay."
      />
      {sum && sum.printed > 0 && (
        <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="recon-summary">
          <Tile k="Markets printed" v={`${sum.printed} of ${sum.rows.length}`} />
          <Tile
            k="Median miss, our call"
            v={
              sum.medianAbsForecastError
                ? fmtPct(Number(sum.medianAbsForecastError), 2, false)
                : DASH
            }
          />
          <Tile
            k="Median miss, frozen price"
            v={sum.medianAbsFrozenError ? fmtPct(Number(sum.medianAbsFrozenError), 2, false) : DASH}
          />
          <Tile k="Call closer than frozen" v={`${sum.forecastCloser} of ${sum.called}`} />
        </div>
      )}
      {/* Phone: one card per stock, each market a row (design system: tables become cards). */}
      <ul className="flex flex-col gap-3 lg:hidden" data-testid="forecast-cards">
        {file.stocks.map((s) => {
          const grey = s.noCall !== null || s.forecast.grade === "C";
          return (
            <li key={s.asset} className="app-card p-4">
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 font-semibold text-ink">
                  <AssetLogo asset={s.asset} size={26} />
                  {s.asset}
                  <Pill tone={grey ? "muted" : "neutral"}>
                    {grey ? "no call" : s.forecast.grade}
                  </Pill>
                </span>
                <span
                  className={cn(
                    "t-num text-[18px] font-medium",
                    grey ? "text-grey-value" : "text-ink",
                  )}
                >
                  <NumberDrawer provenance={forecastProv(s, file)}>
                    {fmtUsd(Number(s.forecast.price))}
                  </NumberDrawer>
                </span>
              </div>
              <ul className="mt-3 flex flex-col gap-2">
                {s.oracles.map((o) => {
                  const r = rows.find(
                    (x) =>
                      x.asset === s.asset && x.protocol === o.protocol && x.market === o.market,
                  );
                  return (
                    <li
                      key={`${o.protocol}:${o.market}`}
                      className="grid grid-cols-3 gap-2 rounded-[12px] bg-surface-2/60 px-3 py-2 text-[12px]"
                    >
                      <span className="col-span-3 text-body">
                        {o.marketName} <span className="text-muted">· {o.printsAt}</span>
                      </span>
                      <span>
                        <span className="block text-muted">Frozen</span>
                        <span className="t-num text-ink">{fmtUsd(Number(o.frozen))}</span>
                      </span>
                      <span>
                        <span className="block text-muted">First print</span>
                        <span className="t-num text-ink">
                          {r?.print ? fmtUsd(Number(r.print)) : "not yet"}
                        </span>
                      </span>
                      <span>
                        <span className="block text-muted">{r?.print ? "Our miss" : "Step"}</span>
                        <span className="t-num text-ink">
                          {grey ? DASH : r?.print ? pct(r.forecastError) : pct(o.expectedStep)}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ul>
      <div className="app-card hidden overflow-x-auto lg:block">
        <table className="w-full min-w-[860px] text-[13px]">
          <thead>
            <tr className="border-b border-line text-left text-[11.5px] text-muted">
              <th className="px-4 py-3 font-medium">Stock</th>
              <th className="px-3 py-3 font-medium">Market</th>
              <th className="px-3 py-3 text-right font-medium">Frozen</th>
              <th className="px-3 py-3 text-right font-medium">Our call</th>
              <th className="px-3 py-3 text-right font-medium">Expected step</th>
              <th className="px-3 py-3 text-right font-medium">First print</th>
              <th className="px-3 py-3 text-right font-medium">Our miss</th>
              <th className="px-4 py-3 text-right font-medium">Frozen miss</th>
            </tr>
          </thead>
          <tbody>
            {file.stocks.flatMap((s) =>
              s.oracles.map((o, k) => {
                const r = rows.find(
                  (x) => x.asset === s.asset && x.protocol === o.protocol && x.market === o.market,
                );
                const grey = s.noCall !== null || s.forecast.grade === "C";
                return (
                  <tr
                    key={`${s.asset}:${o.protocol}:${o.market}`}
                    className="border-b border-line-2 last:border-0 hover:bg-surface-2/60"
                  >
                    <td className="px-4 py-2.5">
                      {k === 0 && (
                        <span className="flex items-center gap-2 font-semibold text-ink">
                          <AssetLogo asset={s.asset} size={22} />
                          {s.asset}
                          <Pill
                            tone={grey ? "muted" : "neutral"}
                            title={s.noCall ?? `grade ${s.forecast.grade}`}
                          >
                            {grey ? "no call" : s.forecast.grade}
                          </Pill>
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-body">
                      {o.marketName} <span className="text-muted">· {o.printsAt}</span>
                    </td>
                    <td className="t-num px-3 py-2.5 text-right text-body">
                      {fmtUsd(Number(o.frozen))}
                    </td>
                    <td
                      className={cn(
                        "t-num px-3 py-2.5 text-right",
                        grey ? "text-grey-value" : "text-ink",
                      )}
                    >
                      <NumberDrawer provenance={forecastProv(s, file)}>
                        {fmtUsd(Number(s.forecast.price))}
                      </NumberDrawer>
                    </td>
                    <td className="t-num px-3 py-2.5 text-right text-body">
                      {grey ? DASH : pct(o.expectedStep)}
                    </td>
                    <td className="t-num px-3 py-2.5 text-right text-ink">
                      {r?.print ? (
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
                        <span className="text-muted">not yet</span>
                      )}
                    </td>
                    <td className="t-num px-3 py-2.5 text-right text-ink">
                      {grey ? DASH : pct(r?.forecastError ?? null)}
                    </td>
                    <td className="t-num px-4 py-2.5 text-right text-body">
                      {pct(r?.frozenError ?? null)}
                    </td>
                  </tr>
                );
              }),
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Tile({ k, v }: { k: string; v: string }) {
  return (
    <div className="app-card px-4 py-3">
      <div className="text-[12px] text-muted">{k}</div>
      <div className="t-num text-[22px] leading-8 font-medium tracking-[-0.02em] text-ink">{v}</div>
    </div>
  );
}

function LoansSection({ data, file }: { data: CalledShot; file: PublicFile }) {
  const s = file.loanSummary;
  const out = data.recon?.loans ?? null;
  const rows = file.loans ?? null;
  return (
    <section className="mb-10">
      <SectionHead
        title="Loans the forecast flags"
        description={`Loans healthy at the frozen price that fall below health 1.15 at the forecast, each priced at its own market's oracle. ${s.loansRead.toLocaleString("en-US")} stock-backed loans read (${fmtUsd(Number(s.debtReadUsd), 0)} of debt).`}
      />
      {!rows ? (
        <div className="app-card flex flex-col gap-2 p-5 md:p-6" data-testid="loans-sealed">
          <div className="text-[15px] font-semibold text-ink">
            Sealed until {data.forecast ? istLabel(data.forecast.revealAt) : "after the reopen"}
          </div>
          <p className="max-w-[640px] text-[13px] leading-5 text-muted">
            The per-loan table is inside the hashed file, so it is committed now without pointing at
            wallets before the reopen: {s.liquidatable} loan{s.liquidatable === 1 ? "" : "s"} below
            health 1 ({fmtUsd(Number(s.debtLiquidatableUsd), 0)} of debt) and {s.watch} on the watch
            list ({fmtUsd(Number(s.debtWatchUsd), 0)}).
          </p>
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
