"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ScreenPanel } from "@/components/app/screen";
import { cn } from "@/lib/cn";
import { postJson, signAndSend } from "@/lib/devnet/client";
import type { DevnetBuild } from "@/lib/devnet/types";
import type { FixQuote, LoanView } from "@/lib/desk/types";
import { FIX_TEXT } from "@/lib/fix/types";
import { fmtNum, fmtUsd } from "@/lib/format";
import { BuildResult, Msg, useDevnetWallet } from "./devnet-console";

const btn =
  "inline-flex items-center justify-center gap-2 rounded-btn px-4 py-2.5 text-[14px] font-medium transition-colors duration-300 ease-template disabled:cursor-not-allowed disabled:opacity-50";
const input =
  "t-num w-full rounded-[12px] border border-line bg-white px-3 py-2.5 text-[14px] text-ink outline-none focus:border-primary";

const REPLICA_HOW: Record<FixQuote["kind"], string> = {
  "repay-from-wallet":
    "Repay part of the debt with replica USDC in the wallet: the replica program's repay instruction.",
  "repay-with-collateral":
    "Sell stock from the loan to the replica market at its oracle price less 0.5% and repay with the proceeds, in one instruction (the replica of a flash repay-with-collateral and a Jupiter swap).",
  "add-collateral": "Deposit more of the same replica stock into the loan.",
};

/** The three fixes for a devnet replica loan, built, simulated and signed with the devnet wallet. */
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
            Fixes are signed by the wallet that owns the loan. Use the demo wallet that opened it in
            this browser, or the wallet you connected on the Devnet page.
          </p>
          <button
            type="button"
            className={cn(btn, "bg-primary text-white hover:bg-black")}
            onClick={() => dw.connectDemo()}
          >
            Use my demo wallet
          </button>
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
            canSign={
              !!dw.signTransaction && (isOwner || (f.kind === "repay-from-wallet" && !!dw.address))
            }
            signer={dw.address}
            sign={dw.signTransaction}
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
  sign,
  onDone,
}: {
  f: FixQuote;
  loan: LoanView;
  symbol?: string;
  canSign: boolean;
  signer: string | null;
  sign: ReturnType<typeof useDevnetWallet>["signTransaction"];
  onDone: () => void;
}) {
  const unit = f.kind === "repay-from-wallet" ? "USDC" : (symbol ?? "shares");
  const suggested =
    f.amountToken !== null && f.amountToken > 0 ? Math.ceil(f.amountToken * 10_000) / 10_000 : 0;
  const [amount, setAmount] = useState(suggested ? String(suggested) : "");
  const [build, setBuild] = useState<DevnetBuild | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; link?: string; tone?: "error" } | null>(null);

  const doBuild = async () => {
    if (!signer) return;
    setBusy("build");
    setMsg(null);
    setBuild(null);
    try {
      setBuild(
        await postJson<DevnetBuild>("/api/devnet/fix", {
          wallet: signer,
          obligation: loan.id,
          kind: f.kind,
          amount: Number(amount),
          symbol,
        }),
      );
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : String(e), tone: "error" });
    } finally {
      setBusy(null);
    }
  };
  const doSign = async () => {
    if (!build?.txBase64 || !sign) return;
    setBusy("sign");
    setMsg(null);
    try {
      const r = await signAndSend(build.txBase64, sign);
      setMsg({
        text: "Signed and confirmed on devnet. The loan is re-read from chain below.",
        link: r.explorer,
      });
      setBuild(null);
      onDone();
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : String(e), tone: "error" });
    } finally {
      setBusy(null);
    }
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
            className={cn(
              btn,
              build?.ok
                ? "border border-line bg-white text-ink hover:bg-off-white"
                : "bg-primary text-white hover:bg-black",
            )}
            disabled={!canSign || !(Number(amount) > 0) || busy !== null}
            onClick={doBuild}
          >
            {busy === "build" ? "Simulating…" : "Build and simulate"}
          </button>
          {build?.ok && (
            <button
              type="button"
              className={cn(btn, "bg-primary text-white hover:bg-black")}
              disabled={busy !== null || !build.simulation?.ok}
              onClick={doSign}
              data-testid={`devnet-sign-${f.kind}`}
            >
              {busy === "sign" ? "Signing…" : "Sign"}
            </button>
          )}
        </div>
        {build && <BuildResult b={build} />}
        {msg && <Msg {...msg} />}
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
