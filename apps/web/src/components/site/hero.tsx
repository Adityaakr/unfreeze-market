"use client";

import Image from "next/image";
import Link from "next/link";
import { motion, useReducedMotion, useScroll, useSpring, useTransform } from "motion/react";
import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { FreezeStatus } from "@/components/ui/freeze-status";
import { Reveal } from "@/components/ui/reveal";
import { appearSpring } from "@/lib/motion";

export function Hero() {
  const mockRef = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  // Template: mock starts tilted (rotateX 20deg, scale .9, y 15) and flattens as the hero scrolls.
  const { scrollYProgress } = useScroll({ target: mockRef, offset: ["start end", "start 30%"] });
  const p = useSpring(scrollYProgress, { stiffness: 400, damping: 60, mass: 1 });
  const rotateX = useTransform(p, [0, 1], [20, 0]);
  const scale = useTransform(p, [0, 1], [0.9, 1]);
  const y = useTransform(p, [0, 1], [15, 0]);

  return (
    <section className="relative overflow-clip px-5 pt-[130px] md:px-[30px] md:pt-[150px] lg:pt-[170px]">
      <Image
        src="/framer/hero-bg.png"
        alt=""
        fill
        priority
        sizes="100vw"
        className="pointer-events-none -z-10 object-cover object-top select-none"
      />
      <div className="mx-auto flex w-full max-w-[1280px] flex-col items-center gap-[60px]">
        <div className="flex w-full max-w-[820px] flex-col items-center gap-10 text-center">
          <div className="flex flex-col items-center gap-5">
            <Reveal delay={0}>
              <FreezeStatus />
            </Reveal>
            <motion.h1
              className="t-h1 text-balance"
              initial={reduce ? false : { opacity: 0, y: 40 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ type: "spring", stiffness: 320, damping: 50, mass: 1 }}
            >
              The 24/7 price layer for tokenized stocks.
            </motion.h1>
            <Reveal delay={0.1}>
              <p className="t-body-lg mx-auto max-w-[660px] text-pretty text-ink/80">
                Tokenized stocks trade around the clock, but lending markets price them at
                Friday&rsquo;s close all weekend. Unfreeze delivers a live weekend price with a
                confidence grade, and scores it in public at every reopen.
              </p>
            </Reveal>
          </div>
          <div className="flex w-full flex-col items-stretch justify-center gap-4 sm:w-auto sm:flex-row sm:items-center sm:gap-5">
            <Reveal delay={0.2}>
              <Button href="/app/desk" size="lg" className="w-full sm:w-auto">
                Launch app
              </Button>
            </Reveal>
            <Reveal delay={0.3}>
              <Button href="/app/position" variant="white" size="lg" className="w-full sm:w-auto">
                Paste a wallet
              </Button>
            </Reveal>
          </div>
          <Reveal delay={0.35}>
            {/* research/out/called-shot-2026-12-14.json: Jupiter Lend closer on 4 of 4,
                Kamino on 4 of 13 stocks (each counted once, docs/called-shot.md) */}
            <p className="t-body mx-auto max-w-[560px] text-ink/70">
              Last weekend&rsquo;s sealed call beat the frozen oracle on{" "}
              <span className="font-medium text-ink">4 of 4</span> Jupiter Lend markets and{" "}
              <span className="font-medium text-ink">4 of 13</span> stocks on Kamino.{" "}
              <Link
                href="/app/called-shot"
                className="font-medium whitespace-nowrap text-ink underline decoration-ink/30 underline-offset-4 hover:decoration-ink"
              >
                See every call&nbsp;&rarr;
              </Link>
            </p>
          </Reveal>
        </div>

        <motion.div
          ref={mockRef}
          className="relative w-full max-w-[1080px] [perspective:1200px]"
          initial={reduce ? false : { opacity: 0, y: 40, scale: 0.9 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ ...appearSpring, delay: 0.2 }}
        >
          <motion.div
            style={reduce ? undefined : { rotateX, scale, y, transformOrigin: "50% 0%" }}
            className="rounded-[26px] border-[2.66px] border-white bg-white/40 p-[6px] shadow-[0_30px_80px_-30px_rgba(55,35,160,0.35)] backdrop-blur-sm"
          >
            <Image
              src="/screens/app.jpg"
              alt="Unfreeze Markets screen: frozen oracle prices beside live shadow prices"
              width={2160}
              height={1280}
              priority
              sizes="(min-width: 1140px) 1068px, 94vw"
              className="h-auto w-full rounded-[20px]"
            />
          </motion.div>
        </motion.div>
      </div>
      {/* Template "Blur": full-width white fade over the bottom of the hero */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[160px] bg-gradient-to-b from-transparent via-white/85 to-white" />
    </section>
  );
}
