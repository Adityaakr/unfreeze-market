import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Hero } from "@/components/app/screen";
import { LiveTape } from "@/components/cg/live-trades";
import { ModeToggle } from "@/components/desk/bits";
import { DeskView } from "@/components/desk/desk-view";
import { WalletEntry } from "@/components/desk/wallet-entry";
import { DEMO_TAKEN_AT, DEMO_WALLETS } from "@/lib/desk/demo";
import { loadDesk } from "@/lib/desk/load";
import { loadDeskMarket } from "@/lib/desk/market";
import { MODE_COOKIE, resolveMode } from "@/lib/desk/mode";
import { DEMO_WALLETS as ALL_WALLETS } from "@/lib/desk/wallets";

export const metadata: Metadata = { title: "Desk" };
export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const sp = await searchParams;
  const mode = resolveMode(sp.mode, (await cookies()).get(MODE_COOKIE)?.value);
  const [data, market] = await Promise.all([loadDesk(mode), loadDeskMarket()]);
  return (
    <>
      <Hero
        title="Desk"
        art="desk"
        headline="See the weekend gap before it lands on the loan."
        sub="Kamino and Jupiter Lend hold Friday's close until Sunday 21:00 ET. The shadow price, built live from CoinGecko perps, venues, Solana pools and treasury data, shows where each stock will reprice."
        aside={<ModeToggle mode={data.mode} takenAt={DEMO_TAKEN_AT} />}
        howHref={null}
      >
        <WalletEntry
          demoWallets={data.mode === "demo" ? DEMO_WALLETS : ALL_WALLETS}
          variant="hero"
          title={null}
        />
      </Hero>
      <div className="mb-6">
        <LiveTape />
      </div>
      <DeskView initial={data} market={market} />
    </>
  );
}
