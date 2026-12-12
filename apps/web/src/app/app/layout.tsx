import type { Metadata } from "next";
import { AppNav } from "@/components/app/app-nav";
import { Logo } from "@/components/site/logo";
import { FreezeStatus } from "@/components/ui/freeze-status";
import { CoinGeckoAttribution, Disclaimer } from "@/components/risk";

export const metadata: Metadata = { title: { default: "App", template: "%s · Unfreeze" } };

/**
 * App shell for the six screens. Screens render inside <main>; each owns its header via
 * <ScreenHeader>. Every screen inherits the footer line and the CoinGecko attribution.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-off-white">
      <div className="mx-auto flex max-w-[1440px]">
        <aside className="sticky top-0 hidden h-dvh w-[260px] shrink-0 flex-col gap-8 border-r border-line bg-white px-4 py-6 lg:flex">
          <Logo className="px-3" />
          <AppNav orientation="vertical" />
          <div className="mt-auto flex flex-col gap-3 px-3">
            <CoinGeckoAttribution />
          </div>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 border-b border-line bg-white/85 backdrop-blur-md">
            <div className="flex h-16 items-center justify-between gap-4 px-5 md:px-8">
              <Logo className="lg:hidden" />
              <FreezeStatus compact className="ml-auto" />
            </div>
            <div className="border-t border-line px-3 py-1.5 lg:hidden">
              <AppNav orientation="horizontal" />
            </div>
          </header>
          <main className="flex-1 px-5 py-8 md:px-8 md:py-10">{children}</main>
          <footer className="flex flex-col gap-2 border-t border-line px-5 py-6 md:flex-row md:items-center md:justify-between md:px-8">
            <Disclaimer />
            <CoinGeckoAttribution />
          </footer>
        </div>
      </div>
    </div>
  );
}
