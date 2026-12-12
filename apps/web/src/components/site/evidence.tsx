import { Button } from "@/components/ui/button";
import { CountUp } from "@/components/ui/count-up";
import { Reveal } from "@/components/ui/reveal";
import { SectionTag } from "@/components/ui/section-tag";

/**
 * Template "Key Metrics". Every figure here is a published, sourced fact from the build spec,
 * not an Unfreeze metric. Sources are named under each number.
 */
const STATS = [
  {
    to: 43.8,
    decimals: 1,
    prefix: "$",
    suffix: "M",
    label: "of xStocks on Kamino and Jupiter Lend",
    source: "RedStone, late Sep 2026",
  },
  {
    to: 50,
    decimals: 0,
    prefix: "~",
    suffix: "h",
    label: "feeds held Friday’s price, Nov 7–8",
    source: "The Defiant",
  },
  {
    to: 7.3,
    decimals: 1,
    prefix: "",
    suffix: "%",
    label: "Nvidia drop the feeds did not see",
    source: "The Defiant",
  },
  {
    from: 80,
    to: 88,
    decimals: 0,
    prefix: "80–",
    suffix: "%",
    label: "of that drop priced by tokens at their lows",
    source: "The Defiant",
  },
];

export function Evidence() {
  return (
    <section
      id="evidence"
      className="scroll-mt-24 bg-white px-5 py-20 md:px-[30px] md:py-[100px] lg:py-[140px]"
    >
      <div className="mx-auto flex max-w-[1280px] flex-col gap-14 md:gap-[60px]">
        <div className="grid items-end gap-8 lg:grid-cols-[1.2fr_1fr] lg:gap-16">
          <Reveal className="flex flex-col items-start gap-6">
            <SectionTag>The evidence</SectionTag>
            <h2 className="t-h3 text-balance">A weekly risk with a date and time on it.</h2>
          </Reveal>
          <Reveal delay={0.1} className="flex flex-col items-start gap-8">
            <p className="t-body text-pretty text-ink">
              Lending markets hold the last price for about two days while tokens and perps keep
              trading. Nothing is liquidated until pricing resumes, then the whole weekend move
              lands at once. Chainlink advises integrators to watch the secondary-market price.
              Unfreeze does that for borrowers.
            </p>
            <Button href="#november">Read what happened</Button>
          </Reveal>
        </div>
        <div className="grid grid-cols-2 gap-x-6 gap-y-10 lg:grid-cols-4">
          {STATS.map((s, i) => (
            <Reveal key={s.label} delay={i * 0.1} className="flex flex-col gap-2">
              <CountUp
                from={"from" in s ? s.from : 0}
                to={s.to}
                decimals={s.decimals}
                prefix={s.prefix}
                suffix={s.suffix}
                className="t-num text-[44px] leading-[1] font-normal tracking-[-0.04em] text-ink md:text-[60px] lg:text-[72px]"
              />
              <span className="t-body text-body">{s.label}</span>
              <span className="text-[12px] text-muted">Source: {s.source}</span>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
