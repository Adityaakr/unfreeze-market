"use client";

import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useState, useSyncExternalStore } from "react";
import { ConnectButton } from "@/components/wallet/connect-button";
import { APP_BUTTON, APP_BUTTON_BASE } from "@/components/ui/button-styles";
import { cn } from "@/lib/cn";

/** SPL Memo program v2. */
const MEMO_PROGRAM = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";

export function memoText(sha256: string, cutoff: string): string {
  return `unfreeze called shot | forecast cut-off ${cutoff} | sha256:${sha256} | unfreeze-market.vercel.app/app/called-shot`;
}

const storeKey = (sha: string) => `uf_stamp_${sha.slice(0, 16)}`;

/**
 * "Stamp forecast": an unsigned mainnet transaction with one Memo instruction carrying the forecast
 * hash. The connected wallet signs and sends it; nothing is signed or sent by the server, and
 * nothing happens until the owner presses the button.
 */
export function StampForecast({
  sha256,
  cutoff,
  stamped,
}: {
  sha256: string;
  cutoff: string;
  /** The memo transaction already on record, if any. */
  stamped: string | null;
}) {
  const { publicKey, sendTransaction } = useWallet();
  const { connection } = useConnection();
  const [sent, setSent] = useState<string | null>(null);
  // A signature sent earlier from this browser (read after hydration; null on the server).
  const saved = useSyncExternalStore(
    () => () => undefined,
    () => window.localStorage.getItem(storeKey(sha256)),
    () => null,
  );
  const sig = sent ?? saved;
  const [state, setState] = useState<"idle" | "signing" | "sent" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  const stamp = async () => {
    if (!publicKey) return;
    setState("signing");
    setError(null);
    try {
      const { PublicKey, TransactionInstruction, TransactionMessage, VersionedTransaction } =
        await import("@solana/web3.js");
      const { blockhash } = await connection.getLatestBlockhash("confirmed");
      const ix = new TransactionInstruction({
        programId: new PublicKey(MEMO_PROGRAM),
        keys: [{ pubkey: publicKey, isSigner: true, isWritable: false }],
        data: new TextEncoder().encode(memoText(sha256, cutoff)) as unknown as Buffer,
      });
      const msg = new TransactionMessage({
        payerKey: publicKey,
        recentBlockhash: blockhash,
        instructions: [ix],
      }).compileToV0Message();
      const s = await sendTransaction(new VersionedTransaction(msg), connection, {
        preflightCommitment: "confirmed",
      });
      window.localStorage.setItem(storeKey(sha256), s);
      setSent(s);
      setState("sent");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The wallet did not send the transaction");
      setState("error");
    }
  };

  const shown = stamped ?? sig;
  if (shown)
    return (
      <div className="flex flex-col gap-1.5" data-testid="stamp-done">
        <a
          href={`https://solscan.io/tx/${shown}`}
          target="_blank"
          rel="noreferrer"
          className={cn(
            APP_BUTTON_BASE,
            APP_BUTTON.outline,
            "h-10 rounded-[13px] px-4 text-[14px]",
          )}
        >
          Memo on Solscan ↗
        </a>
        {!stamped && (
          <p className="max-w-[340px] text-[12px] leading-4 text-muted">
            Sent from this browser. Add the signature to <code>called-shot.json</code> so every
            visitor sees it verified.
          </p>
        )}
      </div>
    );
  return (
    <div className="flex flex-col gap-2" data-testid="stamp">
      {publicKey ? (
        <button
          type="button"
          onClick={stamp}
          disabled={state === "signing"}
          className={cn(
            APP_BUTTON_BASE,
            APP_BUTTON.primary,
            "h-10 rounded-[13px] px-4 text-[14px] active:scale-[0.97]",
          )}
        >
          {state === "signing" ? "Waiting for the wallet…" : "Stamp forecast"}
        </button>
      ) : (
        <ConnectButton onAddress={() => undefined} variant="primary" testId="stamp-connect" />
      )}
      <p className="max-w-[340px] text-[12px] leading-4 text-muted">
        One Memo instruction with the hash, signed by your own wallet on Solana (fee about 0.000005
        SOL). The server never signs.
      </p>
      {error && <p className="text-[12px] text-body">{error}</p>}
    </div>
  );
}

/** Copy a string, with a short confirmation. */
export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
      className={cn(
        APP_BUTTON_BASE,
        APP_BUTTON.ghost,
        "h-8 rounded-[10px] px-3 text-[13px] active:scale-[0.97]",
      )}
    >
      {done ? "Copied" : label}
    </button>
  );
}
