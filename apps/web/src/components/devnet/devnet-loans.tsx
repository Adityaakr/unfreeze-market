import Link from "next/link";
import { SolanaWalletProvider } from "@/components/wallet/wallet-provider";
import { Suspense } from "react";
import { ScreenHeader, ScreenPanel } from "@/components/app/screen";
import { Checkpoints, Notice } from "@/components/desk/bits";
import { LoanCard } from "@/components/position/loan-card";
import { shortAddr } from "@/lib/desk/text";
import { buildDevnetPositions } from "@/lib/devnet/server";
import { fmtTimeUtc } from "@/lib/format";
import { DevnetWalletLink } from "./devnet-wallet-link";

/** Position on devnet: the wallet's replica loans, through the same engine and cards as mainnet. */
export function DevnetLoans({ wallet }: { wallet: string }) {
  return (
    <>
      <ScreenHeader
        title="Position (devnet)"
        lead="Replica loans on devnet, restated at the shadow price and projected to the unfreeze with the same engine as mainnet loans. The replica oracle copies the real one, so these loans freeze and unfreeze with it."
        actions={
          <Link
            href="/app/devnet"
            className="text-[13px] text-primary underline-offset-4 hover:underline"
          >
            Devnet console
          </Link>
        }
      />
      <div className="flex flex-col gap-6">
        <SolanaWalletProvider>
          <DevnetWalletLink current={wallet} />
        </SolanaWalletProvider>
        {wallet ? (
          <Suspense
            key={wallet}
            fallback={
              <div
                className="h-[280px] animate-pulse rounded-panel border border-line bg-surface"
                aria-busy="true"
              />
            }
          >
            <Loans wallet={wallet} />
          </Suspense>
        ) : (
          <ScreenPanel title="No wallet">
            <p className="text-[14px] text-body">
              Connect your devnet wallet above, or open a seeded replica from the Devnet console.
            </p>
          </ScreenPanel>
        )}
      </div>
    </>
  );
}

async function Loans({ wallet }: { wallet: string }) {
  let d;
  try {
    d = await buildDevnetPositions(wallet);
  } catch (e) {
    return (
      <ScreenPanel title="Could not read this wallet on devnet">
        <p className="text-[14px] text-body" data-testid="position-error">
          {e instanceof Error ? e.message : String(e)}
        </p>
      </ScreenPanel>
    );
  }
  return (
    <div className="flex flex-col gap-6" data-testid="position-result" data-net="devnet">
      {d.notice && <Notice>{d.notice}</Notice>}
      <div className="flex flex-col gap-1 md:flex-row md:items-center md:justify-between">
        <div className="text-[15px] text-ink">
          <span className="t-num font-medium" title={d.wallet}>
            {shortAddr(d.wallet)}
          </span>{" "}
          · {d.loans.length} replica loan{d.loans.length === 1 ? "" : "s"} on devnet
        </div>
        <span className="t-num text-[12px] text-muted">read {fmtTimeUtc(d.readAt)}</span>
      </div>
      <Checkpoints clock={d.clock} mode="live" />
      {d.loans.length === 0 ? (
        <ScreenPanel title="No replica loans">
          <p className="text-[14px] text-body" data-testid="position-empty">
            This wallet has no open replica loan with debt.{" "}
            <Link className="text-primary" href="/app/devnet">
              Open one on the Devnet console.
            </Link>
          </p>
        </ScreenPanel>
      ) : (
        d.loans.map((l, i) => (
          <LoanCard
            key={l.id}
            loan={l}
            wallet={d.wallet}
            index={i}
            fixHref={`/app/devnet/fix?wallet=${d.wallet}&loan=${l.id}`}
          />
        ))
      )}
    </div>
  );
}
