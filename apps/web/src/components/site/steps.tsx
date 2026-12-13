"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { appearSpring } from "@/lib/motion";
import { Button } from "@/components/ui/button";
import { Reveal } from "@/components/ui/reveal";
import { SectionTag } from "@/components/ui/section-tag";
import { MockIcon } from "@/components/mocks/mock-chrome";
import { CoverMock, FixMock, ProjectionMock } from "@/components/mocks/feature-mocks";
import { JobIcon } from "./job-icon";

const STEPS = [
  {
    icon: "wallet" as const,
    tab: "Paste a wallet or connect",
    title: "Find every stock-backed loan",
    text: "Paste any Solana address or connect a wallet. Unfreeze reads its Kamino and Jupiter Lend positions, the oracle price each market is using, and when that price last updated.",
    checks: [
      "No signature needed to look",
      "Kamino xStocks, Opening Bell, Jupiter Lend vaults",
      "Works with any pasted address, no wallet needed",
    ],
    cta: { href: "/app/position", label: "Paste an address" },
    mock: <WalletMock />,
  },
  {
    icon: "position" as const,
    tab: "Read the projection",
    title: "See the loan at the unfreeze",
    text: "Each loan is restated at the shadow price and at the low edge of its band, with the liquidation price on a ladder and the odds of liquidation at T1 and T2.",
    checks: [
      "Health now, at shadow and at the low band",
      "Probabilities shown with their sample size",
      "Expected loss next to the cheapest fix",
    ],
    cta: { href: "/app/position", label: "Open a position" },
    mock: <ProjectionMock />,
  },
  {
    icon: "fix" as const,
    tab: "Pick a buffer and sign",
    title: "Repair it with one signature",
    text: "Choose a target health. Unfreeze sizes three repairs, simulates the exact transaction, and only then shows the sign button. After confirmation it re-reads the loan from chain.",
    checks: [
      "Slippage capped at 50 bps on swap legs",
      "Quotes refused beyond 1.5% from shadow",
      "Re-quoted when older than 20 seconds",
    ],
    cta: { href: "/app/fix", label: "See the fix" },
    mock: <FixMock />,
  },
  {
    icon: "cover" as const,
    tab: "Cover the rest or set an alert",
    title: "Insure or get pinged",
    text: "Buy gap cover for the remaining risk, or set a rule like “projected health under 1.10” that sends a Telegram message with a Blink to the prebuilt fix.",
    checks: [
      "Premium priced from real weekend gaps",
      "Signed quotes verified by the program",
      "Settler trust stated on screen",
    ],
    cta: { href: "/app/cover", label: "Price cover" },
    mock: <CoverMock />,
  },
];

const DURATION = 7000;

/** Template "Manage your finances in 4 simple steps": tab row + split card, auto-advancing. */
export function Steps() {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused) return;
    const id = setTimeout(() => setActive((a) => (a + 1) % STEPS.length), DURATION);
    return () => clearTimeout(id);
  }, [active, paused]);
  const step = STEPS[active]!;

  return (
    <section
      id="how"
      className="scroll-mt-24 bg-off-white px-5 py-20 md:px-[30px] md:py-[100px] lg:py-[140px]"
    >
      <div className="mx-auto flex max-w-[1280px] flex-col gap-10 md:gap-[60px]">
        <Reveal className="flex flex-col items-start gap-6">
          <SectionTag>How it works</SectionTag>
          <h2 className="t-h2 max-w-[640px] text-balance">
            From frozen price to signed fix in four steps
          </h2>
        </Reveal>

        <div
          className="flex flex-col gap-6"
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
        >
          <Reveal delay={0.1}>
            <div
              role="tablist"
              aria-label="Steps"
              className="flex flex-wrap gap-2 rounded-card bg-white p-2 md:gap-0"
            >
              {STEPS.map((s, i) => (
                <button
                  key={s.tab}
                  role="tab"
                  aria-selected={i === active}
                  onClick={() => setActive(i)}
                  className={cn(
                    "relative flex items-center gap-2 overflow-hidden rounded-[12px] px-4 py-3 text-[15px] leading-5 transition-colors md:after:mx-3 md:after:h-4 md:after:w-px md:after:bg-line md:last:after:hidden",
                    i === active ? "text-primary" : "text-ink hover:text-primary",
                  )}
                >
                  {i === active && (
                    <motion.span
                      layoutId="step-pill"
                      className="absolute inset-0 rounded-[12px] border border-line bg-white shadow-tag"
                      transition={appearSpring}
                    />
                  )}
                  <span className="relative flex items-center gap-2">
                    <span className="t-num text-[12px] text-muted">0{i + 1}</span>
                    <MockIcon name={s.icon} className="size-4" />
                    {s.tab}
                  </span>
                  {i === active && !paused && (
                    <motion.span
                      key={`bar-${active}`}
                      className="absolute bottom-0 left-0 h-[2px] bg-primary"
                      initial={{ width: "0%" }}
                      animate={{ width: "100%" }}
                      transition={{ duration: DURATION / 1000, ease: "linear" }}
                    />
                  )}
                </button>
              ))}
            </div>
          </Reveal>

          <Reveal delay={0.2} className="overflow-hidden rounded-[16px] bg-white p-2 md:p-4">
            <AnimatePresence mode="wait">
              <motion.div
                key={active}
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ type: "spring", stiffness: 320, damping: 40 }}
                className="grid gap-4 lg:grid-cols-2"
              >
                <div className="flex flex-col justify-center gap-6 rounded-[12px] bg-[radial-gradient(120%_90%_at_0%_0%,#ddc9ff_0%,#f3efff_38%,#ffffff_75%)] p-6 md:p-12 lg:p-16">
                  <span className="grid size-16 place-items-center rounded-[12px] border border-line bg-white">
                    <JobIcon name={step.icon} />
                  </span>
                  <h3 className="t-h4b">{step.title}</h3>
                  <p className="t-body-lg text-pretty md:text-[20px] md:leading-[28px]">
                    {step.text}
                  </p>
                  <ul className="flex flex-col gap-3">
                    {step.checks.map((c) => (
                      <li key={c} className="flex items-center gap-3 text-[17px] text-ink">
                        <span className="grid size-5 place-items-center rounded-full bg-white text-primary shadow-tag">
                          <MockIcon name="check" className="size-3.5" />
                        </span>
                        {c}
                      </li>
                    ))}
                  </ul>
                  <div>
                    <Button href={step.cta.href}>{step.cta.label}</Button>
                  </div>
                </div>
                <div className="flex min-h-[380px] items-center justify-center rounded-[12px] bg-gradient-to-b from-lilac-2 to-lilac-3 p-6 md:p-12">
                  <div className="w-full">{step.mock}</div>
                </div>
              </motion.div>
            </AnimatePresence>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

function WalletMock() {
  return (
    <div className="mx-auto w-full max-w-[330px] rounded-[16px] border border-line bg-white shadow-panel">
      <div className="flex items-center justify-between border-b border-line-2 px-5 py-4">
        <span className="text-[16px] font-medium text-ink">Find loans</span>
        <span className="grid size-8 place-items-center rounded-full border border-line text-ink">
          ×
        </span>
      </div>
      <div className="flex flex-col gap-4 px-5 py-4">
        <label className="flex flex-col gap-2 text-[13px] text-muted">
          Solana address
          <span className="t-num rounded-[10px] border border-line px-3 py-3 text-[13px] text-muted">
            Paste any wallet address…
          </span>
        </label>
        <div className="flex flex-col gap-2 text-[13px]">
          {["Kamino · xStocks market", "Kamino · Opening Bell", "Jupiter Lend · stock vaults"].map(
            (m) => (
              <span
                key={m}
                className="flex items-center justify-between rounded-[10px] bg-off-white px-3 py-2 text-ink"
              >
                {m}
                <MockIcon name="check" className="size-4 text-primary" />
              </span>
            ),
          )}
        </div>
      </div>
      <div className="border-t border-line-2 p-4">
        <span className="block rounded-[10px] bg-primary py-3 text-center text-[14px] font-medium text-white">
          Read positions
        </span>
      </div>
    </div>
  );
}
