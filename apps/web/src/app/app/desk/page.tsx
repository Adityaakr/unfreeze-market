import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Suspense } from "react";
import { Hero, SectionHead } from "@/components/app/screen";
import { MarketStrip } from "@/components/cg/market-strip";
import { MarketsTable, type MarketsRow } from "@/components/cg/markets-table";
import { loadMarketRows } from "@/lib/cg/market";
import type { DeskData } from "@/lib/desk/types";
import { LiveTape } from "@/components/cg/live-trades";
import { ModeToggle } from "@/components/desk/bits";
import { DeskView } from "@/components/desk/desk-view";
import { WalletEntry } from "@/components/desk/wallet-entry";
import { DEMO_TAKEN_AT, DEMO_WALLETS } from "@/lib/desk/demo";
import { loadDesk } from "@/lib/desk/load";
import { loadDeskMarket } from "@/lib/desk/market";
import { MODE_COOKIE, resolveMode } from "@/lib/desk/mode";
import { DEMO_WALLETS as ALL_WALLETS } from "@/lib/desk/wallets";

export const metadata: Metadata = { title: "Markets" };
export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const sp = await searchParams;
  const mode = resolveMode(sp.mode, (await cookies()).get(MODE_COOKIE)?.value);
  const [data, market] = await Promise.all([loadDesk(mode), loadDeskMarket()]);
  return (
    <>
      <Hero
        title="Markets"
        art="desk"
        headline="See the weekend gap before it lands on the loan."
        sub="Kamino and Jupiter Lend hold Friday's close until Sunday 20:00 ET. The shadow price, built live from CoinGecko perps, venues, Solana pools and treasury data, shows where each stock will reprice."
        aside={<ModeToggle mode={data.mode} takenAt={DEMO_TAKEN_AT} />}
        howHref={null}
      >
        <WalletEntry
          demoWallets={data.mode === "demo" ? DEMO_WALLETS : ALL_WALLETS}
          variant="hero"
          title={null}
        />
      </Hero>
      <div className="mb-6 flex flex-col gap-4">
        <MarketStrip />
        <LiveTape />
      </div>
      <DeskView initial={data} market={market} />
      <section className="mt-10">
        <SectionHead
          title="Explore collateral"
          description="Live CoinGecko market data for every stock that backs a loan. Open one for its perps, Solana pools, live swaps, holders and the weekend chart with the oracle freeze shaded."
        />
        <Suspense fallback={<div className="app-card skeleton h-[420px]" aria-busy="true" />}>
          <Collateral desk={data} />
        </Suspense>
      </section>
    </>
  );
}

async function Collateral({ desk }: { desk: DeskData }) {
  const rows = await loadMarketRows();
  const gaps = new Map(desk.rows.map((r) => [r.asset, r]));
  const data: MarketsRow[] = (rows ?? []).map((r) => ({
    ...r,
    gap: gaps.get(r.ticker)?.gap ?? null,
    oracle: gaps.get(r.ticker)?.oracle ?? null,
  }));
  return data.length ? (
    <MarketsTable rows={data} />
  ) : (
    <p className="app-card px-5 py-6 text-[13px] text-muted">
      CoinGecko market data is unavailable right now.
    </p>
  );
}
