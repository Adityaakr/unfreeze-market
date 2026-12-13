import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Suspense } from "react";
import { Hero } from "@/components/app/screen";
import { ModeToggle } from "@/components/desk/bits";
import { LenderView } from "@/components/lender/lender-view";
import { AppButton } from "@/components/ui/app-button";
import { MODE_COOKIE, resolveMode } from "@/lib/desk/mode";
import type { DataMode } from "@/lib/desk/types";
import { LENDER_DEMO_TAKEN_AT, loadLender, marketParam } from "@/lib/lender/server";

export const metadata: Metadata = { title: "Lender" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ market?: string; mode?: string }>;
}) {
  const sp = await searchParams;
  const mode = resolveMode(sp.mode, (await cookies()).get(MODE_COOKIE)?.value);
  const market = marketParam(sp.market);
  const q = `market=${market}&mode=${mode}`;
  return (
    <>
      <Hero
        title="Lender risk"
        art="lender"
        headline="Stress a whole market before the unfreeze."
        sub="Every stock-backed loan on Kamino and Jupiter Lend restated at the shadow price: debt at risk, shortfall if stocks gap 5, 10 or 20%, how much the pools can absorb, and borrowing that passes only at the frozen price."
        aside={<ModeToggle mode={mode} takenAt={LENDER_DEMO_TAKEN_AT} />}
        actions={
          <>
            <AppButton variant="light" icon="docs" href={`/app/lender/report?${q}`}>
              Weekend report
            </AppButton>
            <a
              href={`/api/lender/report?${q}&format=csv&download=1`}
              className="inline-flex h-11 items-center gap-2 rounded-[13px] border border-line bg-surface/40 px-5 text-[14px] font-medium text-ink transition-colors hover:bg-surface-2"
            >
              Export CSV
            </a>
          </>
        }
        howHref={null}
      />
      <Suspense key={`${market}:${mode}`} fallback={<Loading />}>
        <Body mode={mode} market={market} />
      </Suspense>
    </>
  );
}

async function Body({ mode, market }: { mode: DataMode; market: string }) {
  const data = await loadLender(mode, market);
  return <LenderView data={data} />;
}

function Loading() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" data-testid="lender-loading">
      <p className="text-[14px] text-body">
        Reading every open loan from the recorder and restating it at the shadow price…
      </p>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-[132px] animate-pulse rounded-[20px] border border-line bg-surface"
          />
        ))}
      </div>
      <div className="h-[320px] animate-pulse rounded-[20px] border border-line bg-surface" />
    </div>
  );
}
