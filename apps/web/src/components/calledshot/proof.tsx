"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useState } from "react";
import { APP_BUTTON, APP_BUTTON_BASE } from "@/components/ui/button-styles";
import { cn } from "@/lib/cn";
import { appearSpring } from "@/lib/motion";
import { CopyButton, StampForecast } from "./stamp";

const chip =
  "inline-flex h-9 items-center gap-2 rounded-[11px] border border-line bg-surface px-3 text-[13px] text-ink";
const link = cn(chip, "transition-colors hover:bg-surface-2 active:scale-[0.97]");

/**
 * The proof of the call in one row: the hash (copy), the memo that stamps it on Solana (or the
 * button that sends it from the owner's wallet), and the post (or a drawer to copy it). Before the
 * forecast locks there is nothing to prove yet, and the row says when it will be.
 */
export function ProofRow({
  sha,
  cutoff,
  lockLabel,
  memo,
  xPost,
  post,
  raw,
}: {
  /** Null until the recorder has locked the file. */
  sha: string | null;
  cutoff: string | null;
  lockLabel: string;
  memo: { tx: string; verified: boolean | null } | null;
  xPost: string | null;
  post: string | null;
  raw: string | null;
}) {
  if (!sha || !cutoff)
    return (
      <div className="flex flex-wrap items-center gap-2" data-testid="proof">
        <span className={cn(chip, "text-muted")}>sha256 · locks {lockLabel}</span>
        <span
          tabIndex={0}
          title={`Opens when the forecast locks (${lockLabel}). One Memo with the hash, signed by your own wallet; the server never signs.`}
          className="inline-flex h-9 cursor-not-allowed items-center rounded-[11px] bg-primary/40 px-3 text-[13px] text-white"
          data-testid="stamp-disabled"
        >
          Stamp forecast
        </span>
      </div>
    );
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="proof">
      <span className={chip} title={sha}>
        <span className="text-muted">sha256</span>
        <span className="t-num" data-testid="forecast-hash" data-sha={sha}>
          {sha.slice(0, 8)}…{sha.slice(-8)}
        </span>
        <CopyButton text={sha} compact />
      </span>
      {memo ? (
        <a
          className={link}
          href={`https://solscan.io/tx/${memo.tx}`}
          target="_blank"
          rel="noreferrer"
        >
          Memo on Solana{memo.verified ? " · verified" : ""} ↗
        </a>
      ) : (
        <StampForecast sha256={sha} cutoff={cutoff} stamped={null} compact />
      )}
      {xPost ? (
        <a className={link} href={xPost} target="_blank" rel="noreferrer">
          Post on X ↗
        </a>
      ) : (
        post && <PostDrawer text={post} />
      )}
      {raw && (
        <a className={link} href={raw} target="_blank" rel="noreferrer">
          The hashed file ↗
        </a>
      )}
    </div>
  );
}

/** "Copy post" opens a drawer with the post as it will read, copy and open-on-X buttons. */
function PostDrawer({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <>
      <button
        type="button"
        className={link}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        data-testid="post-open"
      >
        Copy post
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            className="fixed inset-0 z-50 flex justify-end bg-ink/20 backdrop-blur-[3px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setOpen(false)}
          >
            <motion.aside
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              className="flex h-full w-full max-w-[440px] flex-col gap-5 overflow-y-auto border-l border-line bg-surface p-6 shadow-float"
              initial={{ x: 40, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: 40, opacity: 0 }}
              transition={appearSpring}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-4">
                <h3 id={titleId} className="text-[20px] font-semibold tracking-[-0.02em] text-ink">
                  The post
                </h3>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="grid size-9 place-items-center rounded-full border border-line text-ink hover:bg-surface-2"
                  aria-label="Close"
                >
                  ×
                </button>
              </div>
              <p
                className="rounded-[14px] border border-line p-4 text-[15px] leading-6 whitespace-pre-line text-ink"
                data-testid="post-text"
              >
                {text}
              </p>
              <div className="flex flex-wrap gap-2">
                <CopyButton text={text} label="Copy post" primary />
                <a
                  href={`https://x.com/intent/post?text=${encodeURIComponent(text)}`}
                  target="_blank"
                  rel="noreferrer"
                  className={cn(
                    APP_BUTTON_BASE,
                    APP_BUTTON.outline,
                    "h-10 rounded-[13px] px-4 text-[14px]",
                  )}
                >
                  Open in X ↗
                </a>
              </div>
              <p className="text-[12px] leading-5 text-muted">
                No wallets in it: the loans stay sealed in the hash.
              </p>
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
