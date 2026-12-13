import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ScreenPanel } from "@/components/app/screen";
import {
  FactsPanel,
  IssuersPanel,
  KpiRow,
  NewsPanel,
  PerpsPanel,
  PoolsPanel,
  TreasuryPanel,
} from "@/components/cg/asset-sections";
import { LiveTrades } from "@/components/cg/live-trades";
import { MarketStrip } from "@/components/cg/market-strip";
import { CgStreamProvider, LivePrice } from "@/components/cg/stream-context";
import { TokenLogo } from "@/components/cg/token-logo";
import { WeekendChart } from "@/components/cg/weekend-chart";
import { CoinGeckoAttribution, NumberDrawer, PricePair } from "@/components/risk";
import { CG_ASSETS, findAsset } from "@/lib/cg/assets";
import { loadCgAsset } from "@/lib/cg/asset-data";
import { withTimeout } from "@/lib/desk/cache";
import { loadAsset } from "@/lib/desk/load";
import { MODE_COOKIE, resolveMode } from "@/lib/desk/mode";
import { fmtPct } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ symbol: string }> }): Promise<Metadata> {
  const { symbol } = await params;
  const a = findAsset(symbol);
  return { title: a ? `${a.symbol} · ${a.name}` : "Asset" };
}

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ symbol: string }>;
  searchParams: Promise<{ mode?: string }>;
}) {
  const [{ symbol }, sp] = await Promise.all([params, searchParams]);
  const a = findAsset(symbol);
  if (!a) notFound();
  const mode = resolveMode(sp.mode, (await cookies()).get(MODE_COOKIE)?.value);
  const [d, desk] = await Promise.all([
    loadCgAsset(a),
    withTimeout(loadAsset(a.ticker, mode), 9_000, "desk").catch(() => null),
  ]);
  const row = desk?.row ?? null;
  const topPool = d.pools?.find((p) => p.baseMint === a.mint) ?? null;
  const logo = d.rwa?.image ?? d.facts?.image ?? null;
  // Pool candles price the raw token; STRCx carries a mint multiplier, so its per-share oracle is not drawn on them.
  const chartOracle = a.ticker === "STRC" ? null : (row?.oracle ?? null);

  return (
    <CgStreamProvider assets={[a.symbol]}>
      <Link href="/app/desk" className="mb-4 inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-ink">
        <span aria-hidden>←</span> Desk
      </Link>

      <header className="mb-6 flex flex-col gap-5 md:flex-row md:items-end md:justify-between" data-testid="asset-header">
        <div className="flex items-center gap-4">
          <TokenLogo src={logo} symbol={a.symbol} size={56} />
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h1 className="text-[30px] leading-9 font-medium tracking-[-0.03em] text-ink md:text-[36px] md:leading-11">{a.symbol}</h1>
              <span className="text-[15px] text-muted">
                {a.name} · {a.issuer} on Solana
              </span>
            </div>
            <LivePrice
              mint={a.mint}
              initial={topPool?.priceUsd ?? d.rwa?.price ?? null}
              initialChange={topPool?.change24h ?? d.rwa?.change24h ?? null}
              className="text-[22px] font-medium text-ink"
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/app/desk/${a.ticker}`}
            className="rounded-btn border border-line bg-white px-4 py-2.5 text-[14px] font-medium text-ink transition-colors hover:border-ink"
          >
            Shadow price sources
          </Link>
          <Link href="/app/position" className="rounded-btn bg-ink px-4 py-2.5 text-[14px] font-medium text-white transition-opacity hover:opacity-90">
            Check a loan
          </Link>
        </div>
      </header>

      {!d.enabled && (
        <p className="mb-6 rounded-card border border-line bg-white px-4 py-3 text-[13px] text-muted">
          CoinGecko is not configured on this server, so market panels show dashes.
        </p>
      )}

      <div className="flex flex-col gap-6">
        <KpiRow d={d} />

        <div className="grid gap-6 [&>*]:min-w-0 lg:grid-cols-[1.6fr_1fr]">
          <ScreenPanel title="Price across the weekend" aside={<CoinGeckoAttribution />}>
            {d.chart ? (
              <WeekendChart chart={d.chart} oracle={chartOracle} symbol={a.symbol} />
            ) : (
              <p className="py-10 text-center text-[13px] text-muted">No chart data from CoinGecko right now.</p>
            )}
          </ScreenPanel>
          <ScreenPanel title="Lending oracle against shadow" aside={<CoinGeckoAttribution />}>
            {row ? (
              <div className="flex flex-col gap-4">
                <PricePair
                  oracle={row.oracle}
                  shadow={row.shadow}
                  band={row.band}
                  grade={row.grade}
                  oracleUpdatedAt={row.oracleUpdatedAt}
                  oracleProvenance={row.prov.oracle}
                  shadowProvenance={row.prov.shadow}
                />
                <div className="flex items-center justify-between border-t border-line-2 pt-3 text-[13px]">
                  <span className="text-muted">Gap at the unfreeze</span>
                  <NumberDrawer provenance={row.prov.gap} className="t-num text-[16px] font-medium text-ink">
                    {fmtPct(row.gap)}
                  </NumberDrawer>
                </div>
                <p className="text-[12px] leading-5 text-muted">
                  The shadow price is built from the perps, venues and Solana pools on this page. Lending markets hold the oracle until
                  pricing resumes; the gap lands on every loan at once.
                </p>
                {desk?.notice && <p className="text-[12px] text-muted">{desk.notice}</p>}
              </div>
            ) : (
              <p className="text-[13px] text-muted">The shadow price for {a.ticker} is not available right now.</p>
            )}
          </ScreenPanel>
        </div>

        <div className="grid gap-6 [&>*]:min-w-0 lg:grid-cols-2">
          <PerpsPanel perps={d.perps} />
          <PoolsPanel pools={d.pools} symbol={a.symbol} mint={a.mint} />
        </div>

        <div className="grid gap-6 [&>*]:min-w-0 lg:grid-cols-[1.4fr_1fr]">
          <ScreenPanel title="Live trades on Solana">
            <LiveTrades assets={[a.symbol]} rows={14} />
          </ScreenPanel>
          <FactsPanel facts={d.facts} holders={d.holders} mint={a.mint} />
        </div>

        {d.treasury && <TreasuryPanel t={d.treasury} shadow={row?.shadow} />}

        <div className="grid gap-6 [&>*]:min-w-0 lg:grid-cols-[1.4fr_1fr]">
          <IssuersPanel d={d} />
          <NewsPanel news={d.news} />
        </div>

        <MarketStrip />

        <nav aria-label="Other assets" className="flex flex-wrap gap-2 text-[13px]">
          {CG_ASSETS.filter((x) => x.symbol !== a.symbol).map((x) => (
            <Link key={x.symbol} href={`/app/asset/${x.symbol}`} className="rounded-pill border border-line bg-white px-3 py-1.5 text-body hover:border-ink hover:text-ink">
              {x.symbol}
            </Link>
          ))}
        </nav>
      </div>
    </CgStreamProvider>
  );
}
