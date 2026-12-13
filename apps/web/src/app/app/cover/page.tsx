import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Suspense } from "react";
import { Hero } from "@/components/app/screen";
import { ModeToggle } from "@/components/desk/bits";
import { CoverScreen, type CoverLoanContext } from "@/components/cover/cover-view";
import { isCoverStock, loadCover, parseTerms } from "@/lib/cover/server";
import { DEMO_TAKEN_AT } from "@/lib/desk/demo";
import { loadPositions } from "@/lib/desk/load";
import { MODE_COOKIE, resolveMode } from "@/lib/desk/mode";
import type { DataMode } from "@/lib/desk/types";

export const metadata: Metadata = { title: "Cover" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type SP = {
  stock?: string;
  strike?: string;
  width?: string;
  notional?: string;
  wallet?: string;
  loan?: string;
  mode?: string;
};

export default async function Page({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const mode = resolveMode(sp.mode, (await cookies()).get(MODE_COOKIE)?.value);
  return (
    <>
      <Hero
        title="Cover"
        art="cover"
        headline="Protection that pays if a stock reopens below your level."
        sub="Priced from ten years of Friday-close to Monday-open moves, or from the live shadow price during the freeze, and settled by a program on Solana devnet."
        aside={<ModeToggle mode={mode} takenAt={DEMO_TAKEN_AT} />}
        howHref={null}
      />
      <Suspense key={JSON.stringify(sp) + mode} fallback={<Loading />}>
        <Cover sp={sp} mode={mode} />
      </Suspense>
    </>
  );
}

/** Strike and notional from a loan: its distance to liquidation and its stock collateral value. */
async function loanContext(sp: SP, mode: DataMode): Promise<CoverLoanContext | null> {
  const wallet = (sp.wallet ?? "").trim();
  if (!wallet) return null;
  const r = await loadPositions(wallet, mode);
  if (!r.ok) return null;
  const loan = sp.loan ? r.data.loans.find((l) => l.id === sp.loan) : r.data.loans[0];
  if (!loan) return null;
  const legs = loan.collateral
    .filter((c) => c.isStock && c.asset && isCoverStock(c.asset))
    .sort((a, b) => (b.valueOracle ?? 0) - (a.valueOracle ?? 0));
  const leg = (sp.stock ? legs.find((c) => c.asset === sp.stock?.toUpperCase()) : null) ?? legs[0];
  if (!leg || !leg.asset || !isCoverStock(leg.asset)) return null;
  const distance =
    leg.liquidationPrice !== null && leg.oracle
      ? Math.max(0, 1 - leg.liquidationPrice / leg.oracle)
      : null;
  return {
    wallet,
    loanId: loan.id,
    label: `${loan.collateral
      .filter((c) => c.isStock)
      .map((c) => c.symbol)
      .join(" + ")} on ${loan.marketName}`,
    stock: leg.asset,
    distance,
    valueUsd: leg.valueOracle,
  };
}

async function Cover({ sp, mode }: { sp: SP; mode: DataMode }) {
  const ctx = await loanContext(sp, mode);
  const strikeFromLoan =
    ctx?.distance != null ? Math.min(3000, Math.round((ctx.distance * 10_000) / 25) * 25) : null;
  const t = parseTerms({
    stock: sp.stock ?? ctx?.stock ?? "NVDA",
    strike: sp.strike ?? strikeFromLoan ?? 500,
    width: sp.width ?? 1000,
    notional:
      sp.notional ??
      (ctx?.valueUsd ? Math.max(10, Math.min(5_000_000, Math.round(ctx.valueUsd))) : 10_000),
  });
  const terms =
    "error" in t
      ? (parseTerms({}) as Exclude<ReturnType<typeof parseTerms>, { error: string }>)
      : t;
  const view = await loadCover(terms, mode);
  if ("error" in t) view.notice = [t.error, view.notice].filter(Boolean).join(" ");
  return <CoverScreen initial={view} context={ctx} />;
}

function Loading() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" data-testid="cover-loading">
      <p className="text-[14px] text-body">
        Reading the gap-cover pool and series on devnet and pricing the cover…
      </p>
      <div className="grid gap-6 lg:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="h-[420px] animate-pulse app-card" />
        ))}
      </div>
    </div>
  );
}
