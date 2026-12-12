"use client";

import { motion } from "motion/react";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { appearSpring } from "@/lib/motion";
import { Button } from "@/components/ui/button";
import { Reveal } from "@/components/ui/reveal";
import { SectionHeader } from "@/components/ui/section";
import { MockIcon } from "@/components/mocks/mock-chrome";

type Protocol = "kamino" | "jupiter";

const OPTIONS: Array<{
  name: string;
  cost: string;
  costNote: string;
  fits: string;
  build: Record<Protocol, string>;
  points: string[];
  featured?: boolean;
}> = [
  {
    name: "Repay from wallet",
    cost: "Network fee",
    costNote: "only",
    fits: "Fits when the wallet holds the debt token.",
    build: {
      kamino: "Kamino repay action",
      jupiter: "getOperateIx with a negative debt amount",
    },
    points: [
      "Smallest change that reaches the target",
      "One instruction, one signature",
      "Health before and after at both prices",
      "Re-read from chain after confirmation",
    ],
  },
  {
    name: "Repay with collateral",
    cost: "Swap + flash",
    costNote: "fee",
    fits: "Fits when there are no spare stablecoins.",
    build: {
      kamino: "getRepayWithCollIxs: flash borrow, repay, withdraw, swap, repay flash",
      jupiter: "Flash loan, Jupiter swap and getOperateIx",
    },
    points: [
      "Swap cost priced at weekend depth",
      "Slippage capped at 50 bps",
      "Refused above 2% price impact",
      "Quote within 1.5% of shadow",
    ],
    featured: true,
  },
  {
    name: "Add collateral",
    cost: "Network fee",
    costNote: "only",
    fits: "Fits when the wallet holds more accepted collateral.",
    build: {
      kamino: "Kamino deposit",
      jupiter: "getOperateIx with a positive collateral amount",
    },
    points: [
      "Sized by the asset’s own threshold",
      "Token-2022 scaled amounts handled",
      "Simulated before the sign button",
      "No funds ever held by Unfreeze",
    ],
  },
];

/** Template "Pricing" section: toggle + three cards, middle card highlighted. */
export function FixOptions() {
  const [protocol, setProtocol] = useState<Protocol>("kamino");
  return (
    <section id="fix" className="scroll-mt-24 px-5 pb-20 md:px-[30px] md:pb-[100px] lg:pb-[140px]">
      <div className="mx-auto flex max-w-[1280px] flex-col items-center gap-10 md:gap-[60px]">
        <SectionHeader
          tag="The fix"
          title="Three repairs, priced before you sign"
          lead="Pick a target health. Unfreeze returns the smallest change that reaches it, three ways, each with its cost and the health it leaves you at."
        />
        <Reveal delay={0.1}>
          <div className="relative flex rounded-[16px] border border-line bg-white p-1 shadow-tag">
            {(["kamino", "jupiter"] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setProtocol(p)}
                className={cn(
                  "relative z-10 rounded-[12px] px-7 py-2.5 text-[17px] transition-colors",
                  protocol === p ? "text-white" : "text-ink",
                )}
              >
                {protocol === p && (
                  <motion.span
                    layoutId="proto-pill"
                    className="absolute inset-0 -z-10 rounded-[12px] bg-primary"
                    transition={appearSpring}
                  />
                )}
                {p === "kamino" ? "Kamino" : "Jupiter Lend"}
              </button>
            ))}
          </div>
        </Reveal>
        <div className="grid w-full gap-6 lg:grid-cols-3">
          {OPTIONS.map((o, i) => (
            <Reveal
              key={o.name}
              delay={i * 0.1}
              className={cn(
                "flex flex-col gap-6 rounded-[20px] border border-line bg-off-white p-3",
                o.featured && "lg:-mt-0",
              )}
            >
              <div
                className={cn(
                  "flex flex-col gap-3 rounded-[16px] border border-line p-6",
                  o.featured
                    ? "bg-white bg-[url('/framer/pricing-bg.png')] bg-cover bg-right-top"
                    : "bg-soft",
                )}
              >
                <h3 className="text-[24px] leading-8 font-medium text-ink">{o.name}</h3>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-[34px] leading-[44px] font-bold tracking-[-0.03em] text-ink md:text-[40px]">
                    {o.cost}
                  </span>
                  <span className="text-[18px] text-ink">/{o.costNote}</span>
                </div>
                <p className="text-[15px] leading-5 text-body">{o.fits}</p>
                <motion.p
                  key={protocol}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="t-num min-h-10 text-[12px] leading-5 text-muted"
                >
                  {o.build[protocol]}
                </motion.p>
              </div>
              <ul className="flex flex-col gap-4 px-6">
                {o.points.map((p) => (
                  <li key={p} className="flex items-center gap-3 text-[17px] leading-6 text-ink">
                    <MockIcon
                      name="check"
                      className={cn("size-4", o.featured ? "text-primary" : "text-ink")}
                    />
                    {p}
                  </li>
                ))}
              </ul>
              <Button
                href="/app/fix"
                variant={o.featured ? "primary" : "outline"}
                className="mt-auto w-full"
              >
                Open the fix
              </Button>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
