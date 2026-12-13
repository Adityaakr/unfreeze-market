import type { Metadata } from "next";
import { cookies } from "next/headers";
import { ScreenHeader, SectionHead } from "@/components/app/screen";
import { LiveTape } from "@/components/cg/live-trades";
import { MarketStrip } from "@/components/cg/market-strip";
import { MarketsTable, type MarketsRow } from "@/components/cg/markets-table";
import { loadLogos, loadMarketRows } from "@/lib/cg/market";
import { withTimeout } from "@/lib/desk/cache";
import { loadDesk } from "@/lib/desk/load";
import { MODE_COOKIE, resolveMode } from "@/lib/desk/mode";

export const metadata: Metadata = { title: "Markets" };
export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const sp = await searchParams;
  const mode = resolveMode(sp.mode, (await cookies()).get(MODE_COOKIE)?.value);
  const [rows, logos, desk] = await Promise.all([
    loadMarketRows(),
    loadLogos(),
    withTimeout(loadDesk(mode), 9_000, "desk").catch(() => null),
  ]);
  const gaps = new Map((desk?.rows ?? []).map((r) => [r.asset, r]));
  const data: MarketsRow[] = (rows ?? []).map((r) => ({
    ...r,
    gap: gaps.get(r.ticker)?.gap ?? null,
    oracle: gaps.get(r.ticker)?.oracle ?? null,
  }));
  return (
    <>
      <ScreenHeader
        title="Markets"
        art="lender"
        headline="Every stock that backs a loan on Solana"
        lead="Thirteen tokenized stocks, ETFs and treasury companies on Kamino and Jupiter Lend, with live CoinGecko market data and the gap between the lending oracle and the shadow price."
      />
      <div className="flex flex-col gap-6">
        <MarketStrip />
        <LiveTape logos={logos} />
        <div>
          <SectionHead
            title="Explore collateral"
            description="Open any asset for its perps, Solana pools, live swaps, holders and the weekend chart with the oracle freeze shaded."
          />
          {data.length ? (
            <MarketsTable rows={data} />
          ) : (
            <p className="app-card px-5 py-6 text-[13px] text-muted">
              CoinGecko market data is unavailable right now.
            </p>
          )}
        </div>
      </div>
    </>
  );
}
