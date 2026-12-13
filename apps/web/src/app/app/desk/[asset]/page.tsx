import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Hero, ScreenPanel } from "@/components/app/screen";
import { AppButton } from "@/components/ui/app-button";
import { Pill } from "@/components/ui/pill";
import { AssetLogo, ProtocolLogo } from "@/components/tokens/token-logo";
import { findAsset } from "@/lib/cg/assets";
import {
  Checkpoints,
  GradeChip,
  MixBar,
  ModeChip,
  ModeToggle,
  Notice,
} from "@/components/desk/bits";
import { ShadowChart } from "@/components/desk/shadow-chart";
import { CoinGeckoAttribution, NumberDrawer, PricePair } from "@/components/risk";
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
  return { title: `${asset.toUpperCase()} · Desk` };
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
  const d = await loadAsset(asset, mode);
  if (!d) notFound();
  const r = d.row;
  const used = d.sources.filter((s) => s.status === "used");
  const dropped = d.sources.filter((s) => s.status === "dropped");

  return (
    <>
      <Link
        href="/app/desk"
        className="mb-4 inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-ink"
      >
        <span aria-hidden>←</span> Desk
      </Link>
      <Hero
        title={`${r.asset} · ${r.name}`}
        art="desk"
        icon={<AssetLogo asset={r.asset} size={56} className="shadow-card ring-4 ring-white" />}
        headline={r.gap !== null ? `Shadow ${fmtPct(r.gap)} from the frozen oracle.` : undefined}
        sub="The frozen oracle price of each lending market against the live shadow price, and every source behind the shadow price with its weight and staleness."
        aside={<ModeToggle mode={d.mode} takenAt={DEMO_TAKEN_AT} />}
        howHref={null}
        actions={
          findAsset(r.asset) ? (
            <AppButton
              href={`/app/asset/${findAsset(r.asset)!.symbol}`}
              variant="light"
              iconRight="chev"
            >
              CoinGecko deep dive
            </AppButton>
          ) : undefined
        }
      />
      {d.notice && (
        <div className="mb-6">
          <Notice>{d.notice}</Notice>
        </div>
      )}
      <div className="flex flex-col gap-6">
        <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
          <ScreenPanel
            title="Oracle against shadow"
            aside={
              <div className="flex items-center gap-2">
                <GradeChip grade={r.grade} />
                <ModeChip mode={r.mode} />
              </div>
            }
          >
            <PricePair
              size="lg"
              oracle={r.oracle}
              shadow={r.shadow}
              band={r.band}
              grade={r.grade}
              oracleUpdatedAt={r.oracleUpdatedAt}
              oracleProvenance={r.prov.oracle}
              shadowProvenance={r.prov.shadow}
            />
            <div className="mt-5 grid grid-cols-2 gap-3 border-t border-line-2 pt-4 md:grid-cols-4">
              <Fact label="Gap">
                <NumberDrawer
                  provenance={r.prov.gap}
                  className="t-num text-[16px] font-medium text-ink"
                >
                  {fmtPct(r.gap)}
                </NumberDrawer>
              </Fact>
              <Fact label="Live sources">
                <NumberDrawer
                  provenance={r.prov.sources}
                  className="t-num text-[16px] font-medium text-ink"
                >
                  {r.sources ?? "—"}
                </NumberDrawer>
              </Fact>
              <Fact label="Band width">
                <NumberDrawer
                  provenance={r.prov.shadow}
                  className="t-num text-[16px] font-medium text-ink"
                >
                  {r.band && r.shadow ? fmtPct((r.band[1] - r.band[0]) / r.shadow, 2, false) : "—"}
                </NumberDrawer>
              </Fact>
              <Fact label="Method">
                <span className="text-[13px] text-ink">
                  {r.method === "engine" ? "Engine recompute" : (r.method ?? "—")}
                </span>
              </Fact>
            </div>
            <MixBar mix={r.mix} legend className="mt-4" />
            <CoinGeckoAttribution className="mt-4" />
          </ScreenPanel>
          <div className="flex flex-col gap-3">
            <Checkpoints clock={d.clock} mode={d.mode} compact />
            <ScreenPanel title="Lending markets">
              {r.markets.length === 0 ? (
                <p className="text-[13px] text-muted">
                  This stock is not collateral on Kamino or Jupiter Lend.
                </p>
              ) : (
                <ul className="flex flex-col divide-y divide-line-2" data-testid="asset-markets">
                  {r.markets.map((m) => (
                    <li
                      key={m.reserve || m.market}
                      className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <ProtocolLogo protocol={m.protocol} size={22} />
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-medium text-ink">
                            {m.marketName}
                          </div>
                          <div className="t-num truncate text-[11px] text-muted">
                            changed {m.lastChange ? fmtTimeUtc(m.lastChange) : "—"}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        <ModeChip mode={m.mode} />
                        <div className="text-right">
                          <NumberDrawer
                            provenance={m.prov.oracle}
                            className="t-num block text-[13px] text-ink"
                          >
                            {fmtUsd(m.oracle)}
                          </NumberDrawer>
                          <NumberDrawer
                            provenance={m.prov.gap}
                            className="t-num block text-[11px] text-primary-2"
                          >
                            {fmtPct(m.gap)}
                          </NumberDrawer>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </ScreenPanel>
          </div>
        </div>

        <ScreenPanel title="Shadow price and band" aside={<CoinGeckoAttribution />}>
          <ShadowChart series={d.series} />
        </ScreenPanel>

        <ScreenPanel
          title={`Sources · ${used.length} used, ${dropped.length} dropped`}
          aside={<CoinGeckoAttribution />}
        >
          <div className="-mx-5 overflow-x-auto md:-mx-6">
            <table className="w-full min-w-[720px] text-[13px]" data-testid="sources-table">
              <thead className="text-[12px] text-muted">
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
