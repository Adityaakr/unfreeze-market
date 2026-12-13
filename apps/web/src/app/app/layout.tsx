import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Rail, TabBar } from "@/components/app/app-nav";
import { TopBar } from "@/components/app/top-bar";
import { CoinGeckoAttribution, Disclaimer } from "@/components/risk";
import { NET_COOKIE, resolveNet } from "@/lib/devnet/net";

export const metadata: Metadata = { title: { default: "App", template: "%s · Unfreeze" } };

/**
 * App shell (dark): icon rail on lg+, bottom tab bar below it, top bar with ⌘K search, freeze
 * countdown and Connect wallet, then the content panel. Screens own their hero (<Hero> or
 * <ScreenHeader>). Every screen inherits the disclaimer and the CoinGecko attribution.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const net = resolveNet(null, (await cookies()).get(NET_COOKIE)?.value);
  return (
    <div className="theme-app min-h-dvh">
      <div className="flex">
        <Rail />
        <div className="flex min-w-0 flex-1 flex-col lg:pr-3">
          <TopBar net={net} />
          <div className="flex flex-1 flex-col rounded-t-[28px] border border-b-0 border-line/70 bg-panel lg:rounded-[28px] lg:border-b lg:mb-3">
            <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 pt-5 pb-10 md:px-8 md:pt-8">
              {children}
            </main>
            <footer className="mx-auto flex w-full max-w-[1320px] flex-col gap-3 border-t border-line px-4 pt-6 pb-28 md:flex-row md:items-center md:justify-between md:px-8 lg:pb-6">
              <Disclaimer />
              <CoinGeckoAttribution />
            </footer>
          </div>
        </div>
      </div>
      <TabBar />
    </div>
  );
}
