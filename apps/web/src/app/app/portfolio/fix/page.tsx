import type { Metadata } from "next";
import Link from "next/link";
import { Hero, ScreenPanel } from "@/components/app/screen";
import { Notice } from "@/components/desk/bits";
import { DevnetFix } from "@/components/devnet/devnet-fix";
import { LoanCard } from "@/components/position/loan-card";
import { buildDevnetPositions } from "@/lib/devnet/server";
import type { PositionData } from "@/lib/desk/types";

export const metadata: Metadata = { title: "Fix" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** The three fixes for one of the connected wallet's loans, each a transaction the wallet signs. */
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
      <Link
        href={`/app/portfolio?wallet=${wallet}`}
        className="mb-4 inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-ink"
      >
        <span aria-hidden>←</span> Portfolio
      </Link>
      <Hero
        title="Fix"
        art="fix"
        headline="Restore your buffer in one signature."
        sub="Repay from the wallet, repay with collateral, or add collateral. Each fix is sized to health 1.25 at the band low, simulated, then signed by your wallet and read back from chain."
        howHref={null}
      />
      {error || !loan ? (
        <ScreenPanel title="No open loan">
          <p className="text-[14px] text-body">
            {error ?? "This wallet has no open loan with debt."}{" "}
            <Link className="text-primary" href="/app/portfolio">
              Open one in Portfolio.
            </Link>
          </p>
        </ScreenPanel>
      ) : (
        <div className="flex flex-col gap-6">
          <LoanCard
            loan={loan}
            wallet={wallet}
            index={0}
            fixHref={`/app/portfolio/fix?wallet=${wallet}&loan=${encodeURIComponent(loan.id)}`}
          />
          <DevnetFix loan={loan} wallet={wallet} />
          {data?.notice && <Notice>{data.notice}</Notice>}
        </div>
      )}
    </>
  );
}
