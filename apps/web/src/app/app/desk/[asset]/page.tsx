import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ScreenPanel } from "@/components/app/screen";
import { AppButton } from "@/components/ui/app-button";
import { PanelTabs } from "@/components/ui/panel-tabs";
import { Pill } from "@/components/ui/pill";
import { AssetLogo, ProtocolLogo } from "@/components/tokens/token-logo";
import { findAsset } from "@/lib/cg/assets";
import { GradeChip, MixBar, ModeChip, ModeToggle, Notice } from "@/components/desk/bits";
import { AssetChart } from "@/components/desk/asset-chart";
import { CoinGeckoAttribution, NumberDrawer } from "@/components/risk";
import { loadCgChart } from "@/lib/cg/asset-data";
import { withTimeout } from "@/lib/desk/cache";
import { cn } from "@/lib/cn";
import { DEMO_TAKEN_AT } from "@/lib/desk/demo";
import { loadAsset } from "@/lib/desk/load";
import { MODE_COOKIE, resolveMode } from "@/lib/desk/mode";
import { fmtCompactUsd, fmtPct, fmtTimeUtc, fmtUsd } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ asset: string }>;
}): Promise<Metadata> {
  const { asset } = await params;
  return { title: `${asset.toUpperCase()} · Markets` };
}

const SOURCE_LABEL = {
  perp: "Perp",
  ticker: "Venue",
  pool: "Solana pool",
  treasury: "Treasury",
} as const;

function age(sec: number | null) {
  if (sec === null) return "—";
  if (sec < 90) return `${Math.round(sec)}s`;
  if (sec < 5400) return `${Math.round(sec / 60)}m`;
  return `${Math.round(sec / 3600)}h`;
}

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ asset: string }>;
  searchParams: Promise<{ mode?: string }>;
}) {
  const [{ asset }, sp] = await Promise.all([params, searchParams]);
  const mode = resolveMode(sp.mode, (await cookies()).get(MODE_COOKIE)?.value);
  const cg = findAsset(asset);
  const [d, chart] = await Promise.all([
    loadAsset(asset, mode),
    cg && mode === "live"
      ? withTimeout(loadCgChart(cg), 6_000, "chart").catch(() => null)
      : Promise.resolve(null),
  ]);
  if (!d) notFound();
  const r = d.row;
  const used = d.sources.filter((s) => s.status === "used");
  const dropped = d.sources.filter((s) => s.status === "dropped");
  const grey = r.grade === "C";
  const byKind = (k: keyof typeof SOURCE_LABEL) => used.filter((s) => s.source === k);
  const venueTabs = (
    [
      ["perp", "Perps"],
      ["ticker", "Venues"],
      ["pool", "Pools"],
      ["treasury", "Treasury"],
    ] as const
  )
    .map(([k, label]) => ({ k, label, rows: byKind(k) }))
    .filter((t) => t.rows.length > 0);
  // STRCx carries a mint multiplier, so its per-share oracle is not drawn on raw pool candles.
  const chartOracle = r.asset === "STRC" ? null : r.oracle;
  return (
    <>
      <nav
        aria-label="Breadcrumb"
        className="mb-6 flex items-center gap-1.5 text-[13px] text-muted"
      >
        <Link href="/app/desk" className="hover:text-ink">
          Markets
        </Link>
        <span aria-hidden>/</span>
        <span className="text-ink">{r.asset}</span>
      </nav>

      <header className="mb-8 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <AssetLogo asset={r.asset} size={40} />
            <h1 className="text-[26px] leading-8 font-medium tracking-[-0.03em] text-ink">
              {r.asset} <span className="text-muted">{r.name}</span>
            </h1>
          </div>
          <div className="mt-5 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <NumberDrawer
              provenance={r.prov.shadow}
              className={cn(
                "t-num text-[44px] leading-[48px] tracking-[-0.03em] md:text-[56px] md:leading-[60px]",
                grey ? "text-grey-value" : "text-ink",
              )}
            >
              {fmtUsd(r.shadow)}
            </NumberDrawer>
            <NumberDrawer
              provenance={r.prov.gap}
              className={cn("t-num text-[17px]", grey ? "text-grey-value" : "text-ink")}
            >
              {!grey && r.gap !== null && r.gap !== 0 && (
                <span
                  aria-hidden
                  className={cn("mr-1 text-[0.7em]", r.gap > 0 ? "text-ice" : "text-muted")}
                >
                  {r.gap > 0 ? "▲" : "▼"}
                </span>
              )}
              {fmtPct(r.gap)}
            </NumberDrawer>
            <span className="text-[14px] text-muted">vs the frozen oracle</span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-muted">
            <span>Shadow price</span>
            <GradeChip grade={r.grade} />
            {r.band && (
              <span className="t-num">
                band {fmtUsd(r.band[0])} – {fmtUsd(r.band[1])}
              </span>
            )}
            <span aria-hidden>·</span>
            <span>
              Oracle <span className="t-num text-body">{fmtUsd(r.oracle)}</span> frozen
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <ModeToggle mode={d.mode} takenAt={DEMO_TAKEN_AT} />
          {cg && (
            <AppButton href={`/app/asset/${cg.symbol}`} variant="light" iconRight="chev">
              Market data
            </AppButton>
          )}
          <AppButton href="/app/position" variant="primary" icon="wallet">
            Check a loan
          </AppButton>
        </div>
      </header>

      {d.notice && (
        <div className="mb-6">
          <Notice>{d.notice}</Notice>
        </div>
      )}

      <div className="flex flex-col gap-6">
        <div className="grid items-start gap-6 [&>*]:min-w-0 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
          <div className="flex flex-col gap-6">
            <section className="app-card p-5 md:p-6" aria-label="Price chart">
              <AssetChart
                series={d.series}
                chart={chart}
                oracle={chartOracle}
                symbol={cg?.symbol ?? r.asset}
              />
              <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-4 border-t border-line pt-5 md:grid-cols-4">
                <Fact label="Oracle (frozen)">
                  <NumberDrawer provenance={r.prov.oracle} className="t-num text-[16px] text-ink">
                    {fmtUsd(r.oracle)}
                  </NumberDrawer>
                </Fact>
                <Fact label="Live sources">
                  <NumberDrawer provenance={r.prov.sources} className="t-num text-[16px] text-ink">
                    {r.sources ?? "—"}
                  </NumberDrawer>
                </Fact>
                <Fact label="Band width">
                  <NumberDrawer provenance={r.prov.shadow} className="t-num text-[16px] text-ink">
                    {r.band && r.shadow
                      ? fmtPct((r.band[1] - r.band[0]) / r.shadow, 2, false)
                      : "—"}
                  </NumberDrawer>
                </Fact>
                <Fact label="Dropped">
                  <span
                    className="t-num text-[16px] text-ink"
                    title={d.dropped.map((x) => `${x.count} ${x.reason}`).join("\n") || undefined}
                  >
                    {dropped.length}
                  </span>
                </Fact>
              </div>
              <MixBar mix={r.mix} legend className="mt-5" />
              <CoinGeckoAttribution className="mt-4" />
            </section>
            <section className="app-card p-5" aria-label="Lending markets">
              <h2 className="mb-3 text-[16px] font-medium tracking-[-0.01em] text-ink">
                Lending markets
              </h2>
              {r.markets.length === 0 ? (
                <p className="text-[13px] text-muted">Not collateral on Kamino or Jupiter Lend.</p>
              ) : (
                <ul className="flex flex-col" data-testid="asset-markets">
                  {r.markets.map((m) => (
                    <li
                      key={m.reserve || m.market}
                      className="flex items-center justify-between gap-3 border-t border-line py-2.5 first:border-t-0 first:pt-0"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <ProtocolLogo protocol={m.protocol} size={22} />
                        <div className="min-w-0">
                          <div className="truncate text-[13.5px] text-ink">{m.marketName}</div>
                          <div className="t-num truncate text-[11.5px] text-muted">
                            changed {m.lastChange ? fmtTimeUtc(m.lastChange) : "—"}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2.5">
                        <ModeChip mode={m.mode} />
                        <div className="text-right">
                          <NumberDrawer
                            provenance={m.prov.oracle}
                            className="t-num block text-[13.5px] text-ink"
                          >
                            {fmtUsd(m.oracle)}
                          </NumberDrawer>
                          <NumberDrawer
                            provenance={m.prov.gap}
                            className="t-num block text-[11.5px] text-muted"
                          >
                            {fmtPct(m.gap)}
                          </NumberDrawer>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <div className="flex flex-col gap-6">
            <section className="app-card p-5" aria-label="Sources by kind">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-[16px] font-medium tracking-[-0.01em] text-ink">Sources</h2>
                <CoinGeckoAttribution />
              </div>
              {venueTabs.length ? (
                <PanelTabs
                  label="Source kind"
                  items={venueTabs.map((t) => ({
                    key: t.k,
                    label: t.label,
                    count: t.rows.length,
                    content: (
                      <ul className="flex flex-col">
                        {t.rows.slice(0, 7).map((s, i) => (
                          <li
                            key={`${s.venue}:${s.instrument}:${i}`}
                            className="flex items-center justify-between gap-3 border-t border-line py-2.5 first:border-t-0 first:pt-0"
                          >
                            <div className="min-w-0">
                              <div
                                className="truncate text-[13.5px] text-ink"
                                title={`${s.venue} ${s.instrument}`}
                              >
                                {s.venue}
                              </div>
                              <div className="t-num text-[11.5px] text-muted">
                                {fmtPct(s.weightShare, 1, false)} weight · {age(s.ageSec)}
                              </div>
                            </div>
                            <NumberDrawer
                              provenance={s.prov}
                              className="t-num shrink-0 text-[13.5px] text-ink"
                            >
                              {fmtUsd(s.price, s.price < 10 ? 4 : 2)}
                            </NumberDrawer>
                          </li>
                        ))}
                      </ul>
                    ),
                  }))}
                />
              ) : (
                <p className="text-[13px] text-muted">No live source this minute.</p>
              )}
            </section>
          </div>
        </div>
        <ScreenPanel
          title={`All sources · ${used.length} used, ${dropped.length} dropped`}
          aside={<CoinGeckoAttribution />}
        >
          <div className="-mx-5 max-h-[560px] overflow-auto md:-mx-6">
            <table className="w-full min-w-[720px] text-[13px]" data-testid="sources-table">
              <thead className="sticky top-0 z-[1] bg-white text-[12px] text-muted">
                <tr className="[&>th]:px-5 [&>th]:py-2 [&>th]:text-left [&>th]:font-normal md:[&>th]:px-6">
                  <th>Source</th>
                  <th>Venue</th>
                  <th className="!text-right">Per share</th>
                  <th className="!text-right">Weight</th>
                  <th className="w-[180px]">Share of weight</th>
                  <th className="!text-right">Age</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {d.sources.slice(0, 60).map((s, i) => (
                  <tr
                    key={`${s.source}:${s.venue}:${s.instrument}:${i}`}
                    className={cn(
                      "border-t border-line-2 [&>td]:px-5 [&>td]:py-2 md:[&>td]:px-6",
                      s.status === "dropped" && "text-muted",
                    )}
                  >
                    <td className="whitespace-nowrap">{SOURCE_LABEL[s.source]}</td>
                    <td className="max-w-[260px] truncate" title={`${s.venue} ${s.instrument}`}>
                      {s.venue}
                      <span className="t-num ml-1.5 text-[11px] text-muted">
                        {s.instrument.length > 20 ? `${s.instrument.slice(0, 6)}…` : s.instrument}
                      </span>
                    </td>
                    <td className="text-right">
                      <NumberDrawer provenance={s.prov} className="t-num">
                        {fmtUsd(s.price, s.price < 10 ? 4 : 2)}
                      </NumberDrawer>
                      {s.basis === "raw" && <span className="ml-1 text-[10px] text-muted">÷m</span>}
                    </td>
                    <td className="t-num text-right">
                      {s.weightUsd > 0 ? fmtCompactUsd(s.weightUsd) : "—"}
                    </td>
                    <td>
                      <div className="h-1.5 w-full overflow-hidden rounded-pill bg-surface-3">
                        <div
                          className="h-full rounded-pill bg-primary"
                          style={{ width: `${Math.min(100, s.weightShare * 100)}%` }}
                        />
                      </div>
                      <span className="t-num text-[11px] text-muted">
                        {fmtPct(s.weightShare, 1, false)}
                      </span>
                    </td>
                    <td className="t-num text-right">{age(s.ageSec)}</td>
                    <td className="text-[12px]">
                      {s.status === "used" ? (
                        <Pill tone="accent">used</Pill>
                      ) : (
                        <span title={s.reason ?? "dropped"}>
                          <Pill tone="muted">{(s.reason ?? "dropped").split(" (")[0]}</Pill>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {d.sources.length > 60 && (
            <p className="mt-3 text-[12px] text-muted">
              Showing the 60 heaviest of {d.sources.length} sources.
            </p>
          )}
          {d.dropped.length > 0 && (
            <p className="mt-3 text-[12px] leading-5 text-muted">
              Dropped: {d.dropped.map((x) => `${x.count} ${x.reason}`).join(" · ")}.
            </p>
          )}
        </ScreenPanel>
      </div>
    </>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[12px] text-muted">{label}</div>
      {children}
    </div>
  );
}
