"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useState } from "react";
import { cn } from "@/lib/cn";
import { fmtTimeUtc } from "@/lib/format";
import type { Provenance } from "@/lib/provenance";
import { appearSpring } from "@/lib/motion";

/**
 * Wrap any displayed number. Clicking it opens a drawer with the formula, inputs, source endpoint
 * and timestamp (spec design rule: "every number opens a drawer"). Without provenance it renders
 * the plain value.
 */
export function NumberDrawer({
  provenance,
  className,
  children,
}: {
  provenance?: Provenance;
  className?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!provenance) return <span className={className}>{children}</span>;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "cursor-help rounded-[4px] decoration-primary/60 decoration-dotted underline-offset-4 transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-primary",
          className,
        )}
        aria-haspopup="dialog"
      >
        {children}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            className="fixed inset-0 z-50 flex justify-end bg-[#02050c]/55 backdrop-blur-[3px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setOpen(false)}
          >
            <motion.aside
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              className="flex h-full w-full max-w-[440px] flex-col gap-6 overflow-y-auto border-l border-line bg-surface p-6 text-left shadow-float"
              initial={{ x: 40, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: 40, opacity: 0 }}
              transition={appearSpring}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="t-eyebrow">How this number is made</div>
                  <h3
                    id={titleId}
                    className="mt-1.5 text-[22px] leading-7 font-semibold tracking-[-0.02em] text-ink"
                  >
                    {provenance.label}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="grid size-9 shrink-0 place-items-center rounded-full border border-line text-ink hover:bg-surface-2"
                  aria-label="Close"
                >
                  ×
                </button>
              </div>
              <div>
                <div className="mb-2 text-[13px] font-medium text-ink">Formula</div>
                <pre className="t-num overflow-x-auto rounded-[12px] bg-off-white p-3 text-[13px] leading-5 whitespace-pre-wrap text-ink">
                  {provenance.formula}
                </pre>
              </div>
              <div>
                <div className="mb-2 text-[13px] font-medium text-ink">Inputs</div>
                <dl className="divide-y divide-line-2 rounded-[12px] border border-line">
                  {provenance.inputs.map((i) => (
                    <div key={i.name} className="flex items-start justify-between gap-4 px-3 py-2">
                      <dt className="text-[13px] text-body">
                        {i.name}
                        {i.note && <span className="block text-[11px] text-muted">{i.note}</span>}
                      </dt>
                      <dd className="t-num text-right text-[13px] text-ink">{i.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div>
                <div className="mb-2 text-[13px] font-medium text-ink">Source</div>
                <ul className="flex flex-col gap-1">
                  {provenance.sources.map((s) => (
                    <li key={s} className="t-num text-[12px] leading-5 break-all text-body">
                      {s}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="flex items-center justify-between border-t border-line pt-4 text-[12px] text-muted">
                <span>As of</span>
                <span className="t-num">{fmtTimeUtc(provenance.asOf)}</span>
              </div>
              {provenance.note && (
                <p className="rounded-[12px] bg-lilac-3 p-3 text-[13px] leading-5 text-body">
                  {provenance.note}
                </p>
              )}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
