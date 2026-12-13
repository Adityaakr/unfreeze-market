import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Suspense } from "react";
import { Hero, ScreenPanel, SectionHead } from "@/components/app/screen";
import { Checkpoints, ModeToggle, Notice } from "@/components/desk/bits";
import { shortAddr } from "@/lib/desk/text";
import { WalletEntry } from "@/components/desk/wallet-entry";
import { LoanCard } from "@/components/position/loan-card";
import { PositionsTable } from "@/components/position/positions-table";
import { Icon } from "@/components/ui/icon";
import { DEMO_TAKEN_AT, DEMO_WALLETS } from "@/lib/desk/demo";
import { loadPositions } from "@/lib/desk/load";
import { MODE_COOKIE, resolveMode } from "@/lib/desk/mode";
import { DevnetLoans } from "@/components/devnet/devnet-loans";
import { NET_COOKIE, resolveNet } from "@/lib/devnet/net";
import type { DataMode } from "@/lib/desk/types";
import { DEMO_WALLETS as ALL_WALLETS } from "@/lib/desk/wallets";
import { fmtCompactUsd, fmtTimeUtc } from "@/lib/format";

export const metadata: Metadata = { title: "Position" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ wallet?: string; mode?: string; net?: string }>;
}) {
  const sp = await searchParams;
  const jar = await cookies();
  const mode = resolveMode(sp.mode, jar.get(MODE_COOKIE)?.value);
  const wallet = (sp.wallet ?? "").trim();
  if (resolveNet(sp.net, jar.get(NET_COOKIE)?.value) === "devnet")
    return <DevnetLoans wallet={wallet} />;
  const wallets = mode === "demo" ? DEMO_WALLETS : ALL_WALLETS;
  return (
    <>
      <Hero
        title="Position"
        art="position"
        headline="Your loan, restated at the unfreeze."
        sub="Every stock-backed loan of a wallet on Kamino and Jupiter Lend at the shadow price: health, liquidation price, the odds at each checkpoint and what a liquidation would cost."
        aside={<ModeToggle mode={mode} takenAt={DEMO_TAKEN_AT} />}
        howHref={null}
      >
        <WalletEntry
          key={wallet}
          initial={wallet}
          variant="hero"
          title={null}
          demoWallets={wallets}
        />
      </Hero>
      <div className="flex flex-col gap-8">
        {wallet ? (
          <Suspense key={`${wallet}:${mode}`} fallback={<Loading wallet={wallet} />}>
            <Loans wallet={wallet} mode={mode} />
          </Suspense>
        ) : (
          <section>
            <SectionHead
              title="What you will see"
              description="Paste any wallet, connect one, or open a real wallet above. Nothing is signed on this screen."
            />
            <ul className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {(
                [
                  [
                    "layers",
                    "Collateral and debt of each loan, the oracle price in use and when it last changed.",
                  ],
                  [
                    "chart",
                    "Health now, at the shadow price and at the band low, each with its formula.",
                  ],
                  [
                    "position",
                    "The liquidation price on a ladder against the oracle, the shadow price and its band.",
                  ],
                  [
                    "clock",
                    "The odds of liquidation at T1 and by T2, with the sample size behind them.",
                  ],
                  ["drop", "What a liquidation would cost, priced with a live Jupiter quote."],
                  ["fix", "The rule: act when the expected loss is larger than the cheapest fix."],
                ] as const
              ).map(([icon, text]) => (
                <li
                  key={text}
                  className="app-card flex gap-3 p-4 text-[14px] leading-[22px] text-body"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-[11px] border border-line bg-surface-2 text-ink">
                    <Icon name={icon} className="size-[18px]" />
                  </span>
                  {text}
                </li>
              ))}
            </ul>
          </section>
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
      <div className="app-card flex flex-col gap-4 p-5 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-[13px] border border-line bg-surface-2 text-primary">
            <Icon name="wallet" className="size-5" />
          </span>
          <div>
            <div className="t-num text-[16px] font-medium text-ink" title={d.wallet}>
              {shortAddr(d.wallet)}
            </div>
            <div className="text-[12.5px] text-muted">
              {d.loans.length} stock-backed loan{d.loans.length === 1 ? "" : "s"}
              {d.skipped > 0 &&
                ` · ${d.skipped} other position${d.skipped === 1 ? "" : "s"} skipped`}
            </div>
          </div>
        </div>
        <dl className="grid grid-cols-3 gap-6 md:flex md:gap-10">
          <div>
            <dt className="text-[12px] text-muted">Collateral</dt>
            <dd className="t-num text-[18px] font-medium text-ink">
              {fmtCompactUsd(d.loans.reduce((s, l) => s + l.collateralUsd, 0))}
            </dd>
          </div>
          <div>
            <dt className="text-[12px] text-muted">Debt</dt>
            <dd className="t-num text-[18px] font-medium text-ink">
              {fmtCompactUsd(d.loans.reduce((s, l) => s + l.debtUsd, 0))}
            </dd>
          </div>
          <div>
            <dt className="text-[12px] text-muted">Read</dt>
            <dd className="t-num text-[13px] leading-7 text-body">
              {fmtTimeUtc(d.readAt).slice(5)}
              {d.mode === "demo" ? " · demo" : ""}
            </dd>
          </div>
        </dl>
      </div>
      <Checkpoints clock={d.clock} mode={d.mode} />
      {d.loans.length > 0 && <PositionsTable loans={d.loans} />}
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
        <div
          key={i}
          className="h-[280px] animate-pulse rounded-[20px] border border-line bg-surface"
        />
      ))}
    </div>
  );
}
