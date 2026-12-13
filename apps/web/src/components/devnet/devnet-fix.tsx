"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { BTN_PRIMARY } from "@/components/act/ui";
import { ScreenPanel } from "@/components/app/screen";
import { ConnectButton } from "@/components/wallet/connect-button";
import type { FixQuote, LoanView } from "@/lib/desk/types";
import { FIX_TEXT } from "@/lib/fix/types";
import { fmtNum, fmtUsd } from "@/lib/format";
import { ActionOutcome, useDevnetAction, useDevnetWallet } from "./devnet-console";

const input =
  "t-num w-full rounded-btn border border-line bg-surface-2 px-3 py-2.5 text-[14px] text-ink outline-none focus:border-primary";

const REPLICA_HOW: Record<FixQuote["kind"], string> = {
  "repay-from-wallet":
    "Repay part of the debt with replica USDC in the wallet: the replica program's repay instruction.",
  "repay-with-collateral":
    "Sell stock from the loan to the replica market at its oracle price less 0.5% and repay with the proceeds, in one instruction (the replica of a flash repay-with-collateral and a Jupiter swap).",
  "add-collateral": "Deposit more of the same replica stock into the loan.",
};

/** The three fixes for a devnet replica loan, each one transaction signed by the connected wallet. */
export function DevnetFix({ loan, wallet }: { loan: LoanView; wallet: string }) {
  const dw = useDevnetWallet();
  const router = useRouter();
  const stock = loan.collateral.find((c) => c.isStock);
  const isOwner = dw.address === wallet;
  return (
    <div className="flex flex-col gap-6" data-testid="devnet-fix">
      {!dw.address ? (
        <ScreenPanel title="Connect the loan's wallet">
          <p className="mb-3 text-[14px] text-body">
            Fixes are signed by the wallet that owns the loan: connect it with its network set to
            Devnet. Any wallet can repay a loan for its owner.
          </p>
          <ConnectButton onAddress={() => undefined} testId="devnet-connect" />
        </ScreenPanel>
      ) : (
        !isOwner && (
          <p className="text-[13px] text-body" data-testid="devnet-not-owner">
            The connected wallet is not this loan&apos;s owner: it can repay the loan for its owner,
            but not move the collateral.
          </p>
        )
      )}
      <div className="grid gap-6 lg:grid-cols-3">
        {loan.fixes.map((f) => (
          <FixOption
            key={f.kind}
            f={f}
            loan={loan}
            symbol={stock?.symbol}
            canSign={isOwner || (f.kind === "repay-from-wallet" && !!dw.address)}
            signer={dw.address}
            onDone={() => router.refresh()}
          />
        ))}
      </div>
    </div>
  );
}

function FixOption({
  f,
  loan,
  symbol,
  canSign,
  signer,
  onDone,
}: {
  f: FixQuote;
  loan: LoanView;
  symbol?: string;
  canSign: boolean;
  signer: string | null;
  onDone: () => void;
}) {
  const unit = f.kind === "repay-from-wallet" ? "USDC" : (symbol ?? "shares");
  const suggested =
    f.amountToken !== null && f.amountToken > 0 ? Math.ceil(f.amountToken * 10_000) / 10_000 : 0;
  const [amount, setAmount] = useState(suggested ? String(suggested) : "");
  const act = useDevnetAction();

  const sign = async () => {
    if (!signer) return;
    const r = await act.run("/api/devnet/fix", {
      wallet: signer,
      obligation: loan.id,
      kind: f.kind,
      amount: Number(amount),
      symbol,
    });
    if (r) onDone();
  };

  return (
    <ScreenPanel
      title={FIX_TEXT[f.kind].label}
      className="flex flex-col"
      aside={!f.feasible && <span className="text-[11px] text-muted">not needed</span>}
    >
      <div className="flex flex-1 flex-col gap-3" data-testid={`devnet-fix-${f.kind}`}>
        <p className="text-[13px] leading-5 text-body">{REPLICA_HOW[f.kind]}</p>
        <div className="t-num text-[12px] text-muted">
          Engine sizing to health 1.25 at the band low:{" "}
          {f.amountToken !== null ? `${fmtNum(f.amountToken, 4)} ${unit}` : "—"} (
          {fmtUsd(f.amountUsd, 2)}
          {f.healthAfter !== null && <>, health after {fmtNum(f.healthAfter, 2)}</>})
        </div>
        <label className="flex flex-col gap-1 text-[12px] text-muted">
          Amount ({unit})
          <input
            className={input}
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
          />
        </label>
        <div className="mt-auto flex flex-wrap gap-2">
          <button
            type="button"
            className={BTN_PRIMARY}
            disabled={!canSign || !(Number(amount) > 0) || act.busy}
            onClick={sign}
            data-testid={`devnet-sign-${f.kind}`}
          >
            {act.busy ? act.busyText : FIX_TEXT[f.kind].label}
          </button>
        </div>
        <ActionOutcome act={act} done="Confirmed on devnet." />
      </div>
    </ScreenPanel>
  );
}

export function BackToPosition({ wallet }: { wallet: string }) {
  return (
    <Link
      href={`/app/position?net=devnet&wallet=${wallet}`}
      className="text-[13px] text-primary underline-offset-4 hover:underline"
    >
      ← Position (devnet)
    </Link>
  );
}
