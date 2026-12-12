import type { Metadata } from "next";
import { cookies } from "next/headers";
import { ScreenHeader } from "@/components/app/screen";
import { ModeToggle } from "@/components/desk/bits";
import { DeskView } from "@/components/desk/desk-view";
import { WalletEntry } from "@/components/desk/wallet-entry";
import { DEMO_TAKEN_AT, DEMO_WALLETS } from "@/lib/desk/demo";
import { loadDesk } from "@/lib/desk/load";
import { MODE_COOKIE, resolveMode } from "@/lib/desk/mode";
import { DEMO_WALLETS as ALL_WALLETS } from "@/lib/desk/wallets";

export const metadata: Metadata = { title: "Desk" };
export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const sp = await searchParams;
  const mode = resolveMode(sp.mode, (await cookies()).get(MODE_COOKIE)?.value);
  const data = await loadDesk(mode);
  return (
    <>
      <ScreenHeader
        title="Desk"
        lead="Every stock that backs a loan on Kamino and Jupiter Lend: the price the lending market holds, the live shadow price built from CoinGecko data, the gap and the time left until pricing resumes."
        actions={<ModeToggle mode={data.mode} takenAt={DEMO_TAKEN_AT} />}
      />
      <div className="flex flex-col gap-6">
        <WalletEntry demoWallets={data.mode === "demo" ? DEMO_WALLETS : ALL_WALLETS} />
        <DeskView initial={data} />
      </div>
    </>
  );
}
