import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { Suspense } from "react";
import { ScreenHeader, ScreenPanel } from "@/components/app/screen";
import { AlertsView, type AlertLoan } from "@/components/alerts/alerts-view";
import { loadPositions } from "@/lib/desk/load";
import { MODE_COOKIE, resolveMode } from "@/lib/desk/mode";
import { shortAddr } from "@/lib/desk/text";
import { DEMO_WALLETS } from "@/lib/desk/wallets";

export const metadata: Metadata = { title: "Alerts" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ wallet?: string; loan?: string; mode?: string }>;
}) {
  const sp = await searchParams;
  const wallet = (sp.wallet ?? "").trim();
  return (
    <>
      <ScreenHeader
        title="Alerts"
        lead="Set a line such as projected health under 1.10. A job checks it every minute of the freeze against the recorder's CoinGecko shadow prices. When it fires you get a Telegram message, a webhook post and an inbox entry, each with a Solana Action link that opens the prebuilt fix for signing."
      />
      {wallet ? (
        <Suspense
          key={wallet}
          fallback={
            <p className="text-[14px] text-body">Reading the loans of {shortAddr(wallet)}…</p>
          }
        >
          <Loaded wallet={wallet} loan={sp.loan ?? ""} modeParam={sp.mode} />
        </Suspense>
      ) : (
        <Pick />
      )}
    </>
  );
}

async function Loaded({
  wallet,
  loan,
  modeParam,
}: {
  wallet: string;
  loan: string;
  modeParam?: string;
}) {
  const mode = resolveMode(modeParam, (await cookies()).get(MODE_COOKIE)?.value);
  const r = await loadPositions(wallet, mode);
  const loans: AlertLoan[] = r.ok
    ? r.data.loans.map((l) => ({
        id: l.id,
        label: `${
          l.collateral
            .filter((c) => c.isStock)
            .map((c) => c.symbol)
            .join(" + ") || "Stock"
        } · ${l.marketName}`,
        healthShadow: l.health.shadow,
        healthConservative: l.health.conservative,
        pLiq: l.probability ? Math.max(l.probability.t1.p, l.probability.t2.p) : null,
        debtUsd: l.debtUsd,
      }))
    : [];
  return (
    <AlertsView
      wallet={wallet}
      loans={loans}
      initialLoan={loan}
      loadError={r.ok ? r.data.notice : r.error}
    />
  );
}

function Pick() {
  return (
    <ScreenPanel title="Watch a wallet">
      <form action="/app/alerts" className="flex flex-col gap-3 md:flex-row">
        <label className="sr-only" htmlFor="alerts-wallet">
          Solana wallet address
        </label>
        <input
          id="alerts-wallet"
          name="wallet"
          data-testid="alerts-wallet-input"
          placeholder="Paste the wallet that owns the loan"
          spellCheck={false}
          autoComplete="off"
          className="t-num min-w-0 flex-1 rounded-btn border border-line bg-off-white px-4 py-3 text-[14px] text-ink outline-none placeholder:font-sans placeholder:text-muted focus:border-primary focus:bg-white"
        />
        <button
          type="submit"
          className="rounded-btn border-[1.5px] border-btn-line bg-primary px-6 py-3 text-[14px] font-bold text-white transition-colors duration-300 ease-template hover:bg-ink"
        >
          Open
        </button>
      </form>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="text-[12px] text-muted">Real wallets with stock-backed loans:</span>
        {DEMO_WALLETS.map((w) => (
          <Link
            key={w.owner}
            href={`/app/alerts?wallet=${w.owner}`}
            data-testid="alerts-demo-wallet"
            className="inline-flex items-center gap-1.5 rounded-pill border border-line bg-off-white px-3 py-1 text-[12px] text-body transition-colors hover:border-primary hover:text-primary"
          >
            <span className="t-num">{shortAddr(w.owner)}</span>
            <span className="text-muted">{w.label}</span>
          </Link>
        ))}
      </div>
    </ScreenPanel>
  );
}
