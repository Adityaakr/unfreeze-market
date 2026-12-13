"use client";

import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { Reveal } from "@/components/ui/reveal";
import { SectionHeader } from "@/components/ui/section";

const QA = [
  {
    q: "Why does a lending market freeze stock prices on weekends?",
    a: "The standard tokenized-equity feed stops publishing from Friday 20:00 ET to Sunday 20:00 ET and holds its last value. Jupiter Lend states prices are locked at the last traded price during weekends and holidays. Nothing is liquidated until pricing resumes, then the whole move lands at once.",
  },
  {
    q: "What is the shadow price?",
    a: "A liquidity-weighted median of every live price for the same share, built from CoinGecko's Solana pool, cross-venue ticker, equity-perp and public-treasury data, stated per share. It carries a band that widens when sources disagree and a grade. A grade C price is shown in grey and never drives a recommendation on its own.",
  },
  {
    q: "When exactly is the unfreeze?",
    a: "Two checkpoints: T1 on Sunday at 20:00 ET, when the overnight session resumes and the feed publishes again, and T2 on Monday at 09:30 ET, when the regular session opens. Market holidays move both; a calendar table decides.",
  },
  {
    q: "Does Unfreeze hold my funds or sign for me?",
    a: "No. Every transaction is built for your own wallet to sign, and simulated with simulateTransaction before the sign button appears. Mainnet is read-only from our side; we never sign with real funds.",
  },
  {
    q: "Is the gap cover real?",
    a: "The pricing uses real Friday-close to Monday-open history and the program runs on Solana's test network with test USDC. A settler key posts prices read from the lending market's mainnet oracle, and the cover screen says so. Production would read the feed account on chain.",
  },
  {
    q: "Which markets are covered?",
    a: "Kamino's xStocks and Opening Bell markets and Jupiter Lend's stock vaults. Unfreeze reads each market's oracle and last update; a market whose feed keeps publishing through the weekend switches to lag mode instead of a cliff.",
  },
  {
    q: "Is this financial advice?",
    a: "No. Unfreeze measures risk: it shows the gap between two prices that already exist and the cost of acting against the expected loss of waiting. It does not predict stock prices. Scores, grades and labels are ours, not CoinGecko fields.",
  },
];

/** Template FAQ: bordered tinted rows, chevron in a white circle, height animation. */
export function Faq() {
  const [open, setOpen] = useState<number | null>(1);
  return (
    <section id="faq" className="scroll-mt-24 px-5 pb-20 md:px-[30px] md:pb-[100px] lg:pb-[140px]">
      <div className="mx-auto flex max-w-[1280px] flex-col items-center gap-10 md:gap-[60px]">
        <SectionHeader
          tag="FAQ"
          title="Frequently asked questions"
          lead="How the freeze works, what the numbers mean and what Unfreeze will and will not do."
        />
        <div className="flex w-full max-w-[1020px] flex-col gap-3">
          {QA.map((item, i) => {
            const isOpen = open === i;
            return (
              <Reveal key={item.q} delay={Math.min(i, 4) * 0.05}>
                <div className="rounded-card border border-line bg-off-white">
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-6 px-5 py-6 text-left md:px-8 md:py-7"
                    aria-expanded={isOpen}
                    onClick={() => setOpen(isOpen ? null : i)}
                  >
                    <span className="text-[18px] leading-6 font-bold text-ink md:text-[20px]">
                      {item.q}
                    </span>
                    <span className="grid size-7 shrink-0 place-items-center rounded-full bg-white text-ink shadow-tag">
                      <svg
                        width="12"
                        height="12"
                        viewBox="0 0 12 12"
                        className={cn("transition-transform duration-300", isOpen && "rotate-180")}
                        aria-hidden
                      >
                        <path
                          d="M2.5 4.5 6 8l3.5-3.5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </span>
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ type: "spring", stiffness: 320, damping: 40 }}
                        className="overflow-hidden"
                      >
                        <p className="t-body max-w-[720px] px-5 pb-6 text-pretty md:px-8 md:pb-7">
                          {item.a}
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </Reveal>
            );
          })}
        </div>
      </div>
    </section>
  );
}
