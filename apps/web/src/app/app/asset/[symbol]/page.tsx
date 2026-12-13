import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Hero, ScreenPanel } from "@/components/app/screen";
import { AppButton } from "@/components/ui/app-button";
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

export async function generateMetadata({
  params,
}: {
  params: Promise<{ symbol: string }>;
}): Promise<Metadata> {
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
      <Hero
        title={a.symbol}
        art={a.kind === "treasury" ? "lender" : a.kind === "etf" ? "cover" : "desk"}
        headline={
          <LivePrice
            mint={a.mint}
            initial={topPool?.priceUsd ?? d.rwa?.price ?? null}
            initialChange={topPool?.change24h ?? d.rwa?.change24h ?? null}
          />
        }
        sub={`${a.name} · ${a.issuer} ${a.kind === "etf" ? "ETF" : "stock"} token on Solana. Every market number on this page is live CoinGecko data: the tokenized aggregate, equity perps, Solana pools, swaps and holders.`}
        aside={
          <span className="hidden md:block">
            <TokenLogo src={logo} symbol={a.symbol} size={64} />
          </span>
        }
        howHref={null}
        actions={
          <>
            <AppButton href="/app/position" variant="light" icon="wallet">
              Check a loan
            </AppButton>
            <AppButton
              href={`/app/desk/${a.ticker}`}
              variant="ghost"
              iconRight="chev"
              className="bg-white/10 text-paper hover:bg-white/15"
            >
              Shadow price sources
            </AppButton>
          </>
        }
      />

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
              <p className="py-10 text-center text-[13px] text-muted">
                No chart data from CoinGecko right now.
              </p>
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
                  <NumberDrawer
                    provenance={row.prov.gap}
                    className="t-num text-[16px] font-medium text-ink"
                  >
                    {fmtPct(row.gap)}
                  </NumberDrawer>
                </div>
                <p className="text-[12px] leading-5 text-muted">
                  The shadow price is built from the perps, venues and Solana pools on this page.
                  Lending markets hold the oracle until pricing resumes; the gap lands on every loan
                  at once.
                </p>
                {desk?.notice && <p className="text-[12px] text-muted">{desk.notice}</p>}
              </div>
            ) : (
              <p className="text-[13px] text-muted">
                The shadow price for {a.ticker} is not available right now.
              </p>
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
            <Link
              key={x.symbol}
              href={`/app/asset/${x.symbol}`}
              className="rounded-pill border border-line bg-white px-3 py-1.5 text-body hover:border-ink hover:text-ink"
            >
              {x.symbol}
            </Link>
          ))}
        </nav>
      </div>
    </CgStreamProvider>
  );
}
