import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { Suspense } from "react";
import { ScreenHeader, ScreenPanel } from "@/components/app/screen";
import { Checkpoints, ModeToggle } from "@/components/desk/bits";
import { FixView } from "@/components/fix/fix-view";
import { DEMO_TAKEN_AT, DEMO_WALLETS } from "@/lib/desk/demo";
import { loadPositions } from "@/lib/desk/load";
import { MODE_COOKIE, resolveMode } from "@/lib/desk/mode";
import { shortAddr } from "@/lib/desk/text";
import type { DataMode } from "@/lib/desk/types";
import { DEMO_WALLETS as ALL_WALLETS } from "@/lib/desk/wallets";
import { parseTarget, planFromView } from "@/lib/fix/server";
import { cn } from "@/lib/cn";
import { fmtNum, fmtUsd } from "@/lib/format";

export const metadata: Metadata = { title: "Fix" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ wallet?: string; loan?: string; target?: string; mode?: string }>;
}) {
  const sp = await searchParams;
  const mode = resolveMode(sp.mode, (await cookies()).get(MODE_COOKIE)?.value);
  const wallet = (sp.wallet ?? "").trim();
  return (
    <>
      <ScreenHeader
        title="Fix"
        lead="Pick a buffer and get the smallest repair that reaches it: repay from the wallet, repay with collateral, or add collateral. Each one is built, simulated on mainnet and shown in plain words before your wallet is asked to sign."
        actions={<ModeToggle mode={mode} takenAt={DEMO_TAKEN_AT} />}
      />
      {wallet ? (
        <Suspense key={`${wallet}:${sp.loan}:${mode}`} fallback={<Loading wallet={wallet} />}>
          <Fix wallet={wallet} loanId={sp.loan ?? ""} target={parseTarget(sp.target)} mode={mode} />
        </Suspense>
      ) : (
        <Pick mode={mode} />
      )}
    </>
  );
}

function Pick({ mode }: { mode: DataMode }) {
  const wallets = mode === "demo" ? DEMO_WALLETS : ALL_WALLETS;
  return (
    <div className="flex flex-col gap-6">
      <ScreenPanel title="Open a loan to fix">
        <form action="/app/fix" className="flex flex-col gap-3 md:flex-row">
          <label className="sr-only" htmlFor="fix-wallet">
            Solana wallet address
          </label>
          <input
            id="fix-wallet"
            name="wallet"
            data-testid="fix-wallet-input"
            placeholder="Paste the wallet that owns the loan"
            spellCheck={false}
            autoComplete="off"
            className="t-num min-w-0 flex-1 rounded-btn border border-line bg-off-white px-4 py-3 text-[14px] text-ink outline-none placeholder:font-sans placeholder:text-muted focus:border-primary focus:bg-white"
          />
          <button
            type="submit"
            className="rounded-btn border-[1.5px] border-btn-line bg-primary px-6 py-3 text-[14px] font-bold text-white transition-colors duration-300 ease-template hover:bg-black"
          >
            Open
          </button>
        </form>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-[12px] text-muted">Real wallets with stock-backed loans:</span>
          {wallets.map((w) => (
            <Link
              key={w.owner}
              href={`/app/fix?wallet=${w.owner}`}
              data-testid="fix-demo-wallet"
              className="inline-flex items-center gap-1.5 rounded-pill border border-line bg-off-white px-3 py-1 text-[12px] text-body transition-colors hover:border-primary hover:text-primary"
            >
              <span className="t-num">{shortAddr(w.owner)}</span>
              <span className="text-muted">{w.label}</span>
            </Link>
          ))}
        </div>
      </ScreenPanel>
      <ScreenPanel title="How a fix works">
        <ol className="grid gap-3 text-[14px] leading-5 text-body md:grid-cols-3">
          <li className="rounded-card bg-off-white p-4">
            <b className="font-medium text-ink">1. Size it.</b> The engine finds the smallest repay, sale or top-up that
            lifts health to your target at the conservative shadow price.
          </li>
          <li className="rounded-card bg-off-white p-4">
            <b className="font-medium text-ink">2. Simulate it.</b> The exact transaction runs through mainnet simulation.
            Swaps are capped at 50 bps slippage and refused above 2% impact or 1.5% from the shadow price.
          </li>
          <li className="rounded-card bg-off-white p-4">
            <b className="font-medium text-ink">3. Sign it.</b> Only the loan owner&apos;s wallet can sign. After it
            confirms, the loan is re-read from chain and shown with the signature.
          </li>
        </ol>
      </ScreenPanel>
    </div>
  );
}

async function Fix({ wallet, loanId, target, mode }: { wallet: string; loanId: string; target: number; mode: DataMode }) {
  const r = await loadPositions(wallet, mode);
  if (!r.ok)
    return (
      <ScreenPanel title="Could not open this wallet">
        <p className="text-[14px] text-body" data-testid="fix-load-error">
          {r.error}
        </p>
      </ScreenPanel>
    );
  const d = r.data;
  const loan = loanId ? d.loans.find((l) => l.id === loanId) : d.loans[0];
  if (!loan)
    return (
      <ScreenPanel title={loanId ? "Loan not found" : "No stock-backed loans"}>
        <p className="text-[14px] text-body" data-testid="fix-load-error">
          {loanId
            ? "This wallet has no open stock-backed loan with that id. It may have been repaid."
            : "This wallet has no open loan backed by a tokenized stock on Kamino or Jupiter Lend."}
        </p>
      </ScreenPanel>
    );
  const plan = planFromView(loan, target, d.mode, d.wallet, d.readAt);
  if (d.notice) plan.notice = [d.notice, plan.notice].filter(Boolean).join(" ");
  return (
    <div className="flex flex-col gap-6">
      <Checkpoints clock={d.clock} mode={d.mode} />
      {d.loans.length > 1 && (
        <nav className="flex flex-wrap items-center gap-2" aria-label="Loans of this wallet">
          <span className="text-[12px] text-muted">{d.loans.length} loans:</span>
          {d.loans.map((l) => (
            <Link
              key={l.id}
              href={`/app/fix?wallet=${wallet}&loan=${encodeURIComponent(l.id)}`}
              className={cn(
                "rounded-pill border px-3 py-1 text-[12px] transition-colors",
                l.id === loan.id ? "border-primary bg-primary text-white" : "border-line bg-white text-body hover:border-primary",
              )}
            >
              {l.collateral.filter((c) => c.isStock).map((c) => c.symbol).join("+")} · {fmtUsd(l.debtUsd, 0)} ·{" "}
              <span className="t-num">{fmtNum(l.health.shadow, 2)}</span>
            </Link>
          ))}
        </nav>
      )}
      <FixView key={`${loan.id}:${d.mode}`} initial={plan} />
    </div>
  );
}

function Loading({ wallet }: { wallet: string }) {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" data-testid="fix-loading">
      <p className="text-[14px] text-body">
        Reading <span className="t-num">{shortAddr(wallet)}</span> from Kamino and Jupiter Lend and sizing the fixes…
      </p>
      {[0, 1].map((i) => (
        <div key={i} className="h-[220px] animate-pulse rounded-panel border border-line bg-white" />
      ))}
    </div>
  );
}
