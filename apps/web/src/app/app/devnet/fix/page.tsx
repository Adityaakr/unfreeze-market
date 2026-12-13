import type { Metadata } from "next";
import { SolanaWalletProvider } from "@/components/wallet/wallet-provider";
import { ScreenHeader, ScreenPanel } from "@/components/app/screen";
import { Notice } from "@/components/desk/bits";
import { BackToPosition, DevnetFix } from "@/components/devnet/devnet-fix";
import { LoanCard } from "@/components/position/loan-card";
import { buildDevnetPositions } from "@/lib/devnet/server";
import type { PositionData } from "@/lib/desk/types";

export const metadata: Metadata = { title: "Fix (devnet)" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ wallet?: string; loan?: string }>;
}) {
  const sp = await searchParams;
  const wallet = (sp.wallet ?? "").trim();
  let data: PositionData | null = null;
  let error: string | null = null;
  try {
    data = await buildDevnetPositions(wallet);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const loan = data?.loans.find((l) => l.id === sp.loan) ?? data?.loans[0] ?? null;
  return (
    <>
      <ScreenHeader
        title="Fix (devnet)"
        lead="Pick a fix for the replica loan. Each one is built for the owner's wallet, simulated on devnet, then signed: a real transaction on the replica market, re-read from chain after it confirms."
        actions={<BackToPosition wallet={wallet} />}
      />
      {error || !loan ? (
        <ScreenPanel title="No replica loan">
          <p className="text-[14px] text-body">
            {error ?? "This wallet has no open replica loan with debt."}
          </p>
        </ScreenPanel>
      ) : (
        <div className="flex flex-col gap-6">
          <LoanCard
            loan={loan}
            wallet={wallet}
            index={0}
            fixHref={`/app/devnet/fix?wallet=${wallet}&loan=${loan.id}`}
          />
          <SolanaWalletProvider>
            <DevnetFix loan={loan} wallet={wallet} />
          </SolanaWalletProvider>
          {data?.notice && <Notice>{data.notice}</Notice>}
        </div>
      )}
    </>
  );
}
