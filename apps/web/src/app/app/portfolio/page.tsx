import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Hero, ScreenPanel, SectionHead } from "@/components/app/screen";
import { Checkpoints, Notice } from "@/components/desk/bits";
import { DevnetConsole } from "@/components/devnet/devnet-console";
import { PortfolioSync } from "@/components/portfolio/portfolio-sync";
import { LoanCard } from "@/components/position/loan-card";
import { PositionsTable } from "@/components/position/positions-table";
import { shortAddr } from "@/lib/desk/text";
import { buildDevnetPositions, devnetStatus } from "@/lib/devnet/server";
import type { DevnetStatus } from "@/lib/devnet/types";
import { fmtCompactUsd, fmtTimeUtc } from "@/lib/format";

export const metadata: Metadata = { title: "Portfolio" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The connected wallet: its stock-backed loans restated at the shadow price, opening a loan, and
 * the way to each fix. Every action is a transaction the wallet signs (docs/devnet.md).
 */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ wallet?: string }>;
}) {
  const wallet = ((await searchParams).wallet ?? "").trim();
  let status: DevnetStatus | null = null;
  let error: string | null = null;
  try {
    status = await devnetStatus();
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  return (
    <>
      <PortfolioSync wallet={wallet} />
      <Hero
        title="Portfolio"
        art="position"
        headline="Your loans, restated at the unfreeze."
        sub="Borrow against tokenized stocks, see each loan at the live shadow price with its odds of liquidation at T1 and T2, and fix it in one signature before pricing resumes."
        howHref={null}
      />
      <div className="flex flex-col gap-8">
        {wallet && (
          <Suspense
            key={wallet}
            fallback={
              <div className="app-card h-[220px] p-6" aria-busy="true">
                <div className="skeleton h-5 w-[200px]" />
                <div className="skeleton mt-4 h-8 w-[320px]" />
              </div>
            }
          >
            <Loans wallet={wallet} />
          </Suspense>
        )}
        {error || !status ? (
          <ScreenPanel title="Markets are unavailable">
            <p className="text-[14px] text-body" data-testid="devnet-error">
              Could not read the lending markets right now. {error}
            </p>
          </ScreenPanel>
        ) : (
          <section data-testid="devnet-page">
            <SectionHead
              title={wallet ? "Account" : "Get started"}
              description="Connect your wallet, get test funds, then borrow against a tokenized stock. Your wallet signs every step."
            />
            <DevnetConsole status={status} />
          </section>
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
      <ScreenPanel title="Could not read this wallet">
        <p className="text-[14px] text-body" data-testid="position-error">
          {e instanceof Error ? e.message : String(e)}
        </p>
      </ScreenPanel>
    );
  }
  return (
    <section id="loans" className="flex flex-col gap-6" data-testid="position-result">
      <SectionHead
        title="Your loans"
        description={`${shortAddr(d.wallet)} · read ${fmtTimeUtc(d.readAt).slice(5)}`}
        aside={
          d.loans.length > 0 ? (
            <dl className="flex gap-8">
              <div>
                <dt className="text-[12px] text-muted">Collateral</dt>
                <dd className="t-num text-[18px] text-ink">
                  {fmtCompactUsd(d.loans.reduce((s, l) => s + l.collateralUsd, 0))}
                </dd>
              </div>
              <div>
                <dt className="text-[12px] text-muted">Debt</dt>
                <dd className="t-num text-[18px] text-ink">
                  {fmtCompactUsd(d.loans.reduce((s, l) => s + l.debtUsd, 0))}
                </dd>
              </div>
            </dl>
          ) : undefined
        }
      />
      {d.notice && <Notice>{d.notice}</Notice>}
      <Checkpoints clock={d.clock} mode="live" />
      {d.loans.length === 0 ? (
        <div className="app-card flex flex-col items-start gap-2 p-6" data-testid="position-empty">
          <h3 className="text-[18px] font-medium tracking-[-0.02em] text-ink">No open loans yet</h3>
          <p className="max-w-[560px] text-[15px] text-body">
            Open one below: pick a market and a stock, choose how much to borrow, and sign. It shows
            up here with its health at the shadow price.
          </p>
        </div>
      ) : (
        <>
          <PositionsTable loans={d.loans} />
          {d.loans.map((l, i) => (
            <LoanCard
              key={l.id}
              loan={l}
              wallet={d.wallet}
              index={i}
              fixHref={`/app/portfolio/fix?wallet=${d.wallet}&loan=${encodeURIComponent(l.id)}`}
            />
          ))}
        </>
      )}
      <Link href="/app/cover" className="self-start text-[14px] font-medium text-primary">
        Insure what is left with weekend cover →
      </Link>
    </section>
  );
}
