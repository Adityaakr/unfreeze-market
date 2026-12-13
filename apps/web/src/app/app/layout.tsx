import type { Metadata } from "next";
import { Rail, TabBar } from "@/components/app/app-nav";
import { TopBar } from "@/components/app/top-bar";
import { CoinGeckoAttribution, Disclaimer } from "@/components/risk";
import { SolanaWalletProvider } from "@/components/wallet/wallet-provider";

export const metadata: Metadata = { title: { default: "App", template: "%s · Unfreeze" } };

/**
 * App shell (light, the homepage palette): floating white sidebar on lg+, bottom tab bar below
 * it, a top bar with ⌘K search, freeze countdown and Connect wallet, then the screen on the
 * off-white canvas. One wallet context spans the shell and every screen. Screens own their hero (<Hero> or <ScreenHeader>). Every screen inherits the
 * disclaimer and the CoinGecko attribution.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <SolanaWalletProvider>
      <div className="theme-app min-h-dvh">
        <div className="flex">
          <Rail />
          <div className="flex min-w-0 flex-1 flex-col">
            <TopBar />
            <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 pt-2 pb-10 md:px-8 md:pt-3">
              {children}
            </main>
            <footer className="mx-auto w-full max-w-[1320px] px-4 pb-28 md:px-8 lg:pb-6">
              <div className="flex flex-col gap-3 border-t border-line pt-6 md:flex-row md:items-center md:justify-between">
                <Disclaimer />
                <CoinGeckoAttribution />
              </div>
            </footer>
          </div>
        </div>
        <TabBar />
      </div>
    </SolanaWalletProvider>
  );
}
