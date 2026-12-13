import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { Suspense } from "react";
import { Hero, ScreenPanel } from "@/components/app/screen";
import { Icon } from "@/components/ui/icon";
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
import { AppButton } from "@/components/ui/app-button";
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
      <Hero
        title="Fix"
        art="fix"
        headline="The smallest repair that gets a loan to a safe buffer."
        sub="Repay from the wallet, repay with collateral, or add collateral. Each one is built, simulated against the live market and explained in plain words before your wallet is asked to sign."
        aside={<ModeToggle mode={mode} takenAt={DEMO_TAKEN_AT} />}
        howHref={null}
      >
        {!wallet && <WalletForm mode={mode} />}
      </Hero>
      {wallet ? (
        <Suspense key={`${wallet}:${sp.loan}:${mode}`} fallback={<Loading wallet={wallet} />}>
          <Fix wallet={wallet} loanId={sp.loan ?? ""} target={parseTarget(sp.target)} mode={mode} />
        </Suspense>
      ) : (
        <Pick />
      )}
    </>
  );
}

function WalletForm({ mode }: { mode: DataMode }) {
  const wallets = mode === "demo" ? DEMO_WALLETS : ALL_WALLETS;
  return (
    <div className="max-w-[760px]">
      <form action="/app/fix" className="flex flex-col gap-2.5 md:flex-row">
        <label className="sr-only" htmlFor="fix-wallet">
          Solana wallet address
        </label>
        <div className="flex h-12 min-w-0 shrink-0 items-center md:flex-1 gap-2.5 rounded-[14px] border border-line bg-white px-3.5 shadow-[0_1px_2px_rgb(12_12_12/0.04)] transition-[border-color,box-shadow] focus-within:border-primary/60 focus-within:ring-4 focus-within:ring-lilac-3">
          <Icon name="wallet" className="size-[18px] text-muted" />
          <input
            id="fix-wallet"
            name="wallet"
            data-testid="fix-wallet-input"
            placeholder="Paste the wallet that owns the loan"
            spellCheck={false}
            autoComplete="off"
            className="t-num min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:font-sans placeholder:text-muted"
          />
        </div>
        <AppButton type="submit" variant="primary" className="h-12 rounded-[14px]">
          Open <Icon name="chev" className="size-4" />
        </AppButton>
      </form>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="mr-1 text-[12px] text-muted">Real wallets with stock-backed loans</span>
        {wallets.map((w) => (
          <Link
            key={w.owner}
            href={`/app/fix?wallet=${w.owner}`}
            data-testid="fix-demo-wallet"
            className="inline-flex h-8 items-center gap-2 rounded-pill border border-line bg-white/85 px-3 text-[12px] text-body backdrop-blur-sm transition-colors hover:border-lilac hover:bg-white hover:text-ink"
          >
            <span className="t-num">{shortAddr(w.owner)}</span>
            <span className="text-muted">{w.label}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

function Pick() {
  return (
    <div className="flex flex-col gap-6">
      <ScreenPanel title="How a fix works">
        <ol className="grid gap-3 text-[14px] leading-5 text-body md:grid-cols-3">
          <li className="rounded-[16px] bg-surface-2/60 p-4">
            <b className="font-medium text-ink">1. Size it.</b> The engine finds the smallest repay,
            sale or top-up that lifts health to your target at the conservative shadow price.
          </li>
          <li className="rounded-[16px] bg-surface-2/60 p-4">
            <b className="font-medium text-ink">2. Simulate it.</b> The exact transaction runs
            through mainnet simulation. Swaps are capped at 50 bps slippage and refused above 2%
            impact or 1.5% from the shadow price.
          </li>
          <li className="rounded-[16px] bg-surface-2/60 p-4">
            <b className="font-medium text-ink">3. Sign it.</b> Only the loan owner&apos;s wallet
            can sign. After it confirms, the loan is re-read from chain and shown with the
            signature.
          </li>
        </ol>
      </ScreenPanel>
    </div>
  );
}

async function Fix({
  wallet,
  loanId,
  target,
  mode,
}: {
  wallet: string;
  loanId: string;
  target: number;
  mode: DataMode;
}) {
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
                l.id === loan.id
                  ? "border-primary/50 bg-lilac-3 text-primary"
                  : "border-line bg-white text-body hover:border-lilac hover:text-ink",
              )}
            >
              {l.collateral
                .filter((c) => c.isStock)
                .map((c) => c.symbol)
                .join("+")}{" "}
              · {fmtUsd(l.debtUsd, 0)} · <span className="t-num">{fmtNum(l.health.shadow, 2)}</span>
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
        Reading <span className="t-num">{shortAddr(wallet)}</span> from Kamino and Jupiter Lend and
        sizing the fixes…
      </p>
      {[0, 1].map((i) => (
        <div key={i} className="h-[220px] animate-pulse app-card" />
      ))}
    </div>
  );
}
