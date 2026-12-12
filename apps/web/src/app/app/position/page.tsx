import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Suspense } from "react";
import { ScreenHeader, ScreenPanel } from "@/components/app/screen";
import { Checkpoints, ModeToggle, Notice } from "@/components/desk/bits";
import { shortAddr } from "@/lib/desk/text";
import { WalletEntry } from "@/components/desk/wallet-entry";
import { LoanCard } from "@/components/position/loan-card";
import { DEMO_TAKEN_AT, DEMO_WALLETS } from "@/lib/desk/demo";
import { loadPositions } from "@/lib/desk/load";
import { MODE_COOKIE, resolveMode } from "@/lib/desk/mode";
import type { DataMode } from "@/lib/desk/types";
import { DEMO_WALLETS as ALL_WALLETS } from "@/lib/desk/wallets";
import { fmtTimeUtc } from "@/lib/format";

export const metadata: Metadata = { title: "Position" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ wallet?: string; mode?: string }>;
}) {
  const sp = await searchParams;
  const mode = resolveMode(sp.mode, (await cookies()).get(MODE_COOKIE)?.value);
  const wallet = (sp.wallet ?? "").trim();
  return (
    <>
      <ScreenHeader
        title="Position"
        lead="Every stock-backed loan of a wallet on Kamino and Jupiter Lend, restated at the shadow price and projected to the unfreeze: health, liquidation price, the odds at each checkpoint and what a liquidation would cost."
        actions={<ModeToggle mode={mode} takenAt={DEMO_TAKEN_AT} />}
      />
      <div className="flex flex-col gap-6">
        <WalletEntry
          key={wallet}
          initial={wallet}
          title={wallet ? "Another wallet" : "Paste a wallet or connect one"}
          demoWallets={mode === "demo" ? DEMO_WALLETS : ALL_WALLETS}
        />
        {wallet ? (
          <Suspense key={`${wallet}:${mode}`} fallback={<Loading wallet={wallet} />}>
            <Loans wallet={wallet} mode={mode} />
          </Suspense>
        ) : (
          <ScreenPanel title="What you will see">
            <ul className="grid gap-3 text-[14px] leading-5 text-body md:grid-cols-2">
              <li>Collateral and debt of each loan, the oracle price in use and when it last changed.</li>
              <li>Health now, at the shadow price and at the band low, each with its formula.</li>
              <li>The liquidation price on a ladder against the oracle, the shadow price and its band.</li>
              <li>The odds of liquidation at T1 and by T2, with the sample size behind them.</li>
              <li>What a liquidation would cost, priced with a live Jupiter quote.</li>
              <li>The rule: act when the expected loss is larger than the cheapest fix.</li>
            </ul>
          </ScreenPanel>
        )}
      </div>
    </>
  );
}

async function Loans({ wallet, mode }: { wallet: string; mode: DataMode }) {
  const r = await loadPositions(wallet, mode);
  if (!r.ok)
    return (
      <ScreenPanel title="Could not open this wallet">
        <p className="text-[14px] text-body" data-testid="position-error">
          {r.error}
        </p>
      </ScreenPanel>
    );
  const d = r.data;
  return (
    <div className="flex flex-col gap-6" data-testid="position-result">
      {d.notice && <Notice>{d.notice}</Notice>}
      {d.errors.length > 0 && <Notice>Partly read: {d.errors.join(" · ")}</Notice>}
      <div className="flex flex-col gap-1 md:flex-row md:items-center md:justify-between">
        <div className="text-[15px] text-ink">
          <span className="t-num font-medium" title={d.wallet}>
            {shortAddr(d.wallet)}
          </span>{" "}
          · {d.loans.length} stock-backed loan{d.loans.length === 1 ? "" : "s"}
          {d.skipped > 0 && <span className="text-muted"> · {d.skipped} other position{d.skipped === 1 ? "" : "s"} skipped</span>}
        </div>
        <span className="t-num text-[12px] text-muted">
          read {fmtTimeUtc(d.readAt)}
          {d.mode === "demo" ? " · demo snapshot" : ""}
        </span>
      </div>
      <Checkpoints clock={d.clock} mode={d.mode} />
      {d.loans.length === 0 ? (
        <ScreenPanel title="No stock-backed loans">
          <p className="text-[14px] text-body" data-testid="position-empty">
            This wallet has no open loan backed by a tokenized stock on Kamino or Jupiter Lend.
          </p>
        </ScreenPanel>
      ) : (
        d.loans.map((l, i) => <LoanCard key={l.id} loan={l} wallet={d.wallet} index={i} />)
      )}
    </div>
  );
}

function Loading({ wallet }: { wallet: string }) {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" data-testid="position-loading">
      <p className="text-[14px] text-body">
        Reading <span className="t-num">{shortAddr(wallet)}</span> from Kamino and Jupiter Lend, and
        pricing a liquidation with Jupiter…
      </p>
      {[0, 1].map((i) => (
        <div key={i} className="h-[280px] animate-pulse rounded-panel border border-line bg-white" />
      ))}
    </div>
  );
}
