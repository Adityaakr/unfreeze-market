import { Reveal } from "@/components/ui/reveal";
import { SectionHeader } from "@/components/ui/section";

/**
 * Template "Testimonials" replaced with dated, sourced events (no invented customers).
 * Text paraphrases the cited reports.
 */
const EVENTS = [
  {
    date: "Nov 7–8",
    text: "Nvidia fell 7.3%. Feeds on Morpho and Aave held Friday’s price for about 50 hours, while tokens had priced 80–88% of the drop at their lows.",
    source: "The Defiant",
  },
  {
    date: "Nov 14–15",
    text: "Lending feeds missed a weekend rally, then stepped up just before it reversed.",
    source: "The Defiant",
  },
  {
    date: "Nov 23",
    text: "NVDAx moved from about $136 to about $158 in five minutes before the Nasdaq open.",
    source: "Solana Compass",
  },
  {
    date: "Late Sep",
    text: "$43.8M of xStocks sat on Kamino and Jupiter Lend, and $25.4M of tokenized Forward Industries shares sat in Kamino’s Opening Bell market.",
    source: "RedStone",
  },
];

export function November() {
  return (
    <section
      id="november"
      className="scroll-mt-24 px-5 pb-20 md:px-[30px] md:pb-[100px] lg:pb-[140px]"
    >
      <div className="mx-auto flex max-w-[1280px] flex-col gap-10 md:gap-[60px]">
        <SectionHeader
          tag="November 2026"
          title="Three weekends that show the problem"
          lead="Published analysis covered Morpho and Aave. No equivalent was found for Kamino or Jupiter Lend, so Unfreeze replays those weekends on Solana."
        />
        <div className="grid gap-6 md:grid-cols-2">
          {EVENTS.map((e, i) => (
            <Reveal
              key={e.date}
              delay={(i % 2) * 0.1}
              className="flex flex-col gap-8 rounded-card border border-line bg-off-white p-6 md:p-10"
            >
              <span className="t-num text-[34px] leading-none font-medium tracking-[-0.04em] text-primary md:text-[40px]">
                {e.date}
              </span>
              <p className="text-[20px] leading-[30px] font-medium tracking-[-0.01em] text-ink text-pretty md:text-[24px] md:leading-8">
                {e.text}
              </p>
              <div className="mt-auto flex items-center gap-4">
                <span className="grid size-[60px] place-items-center rounded-full bg-white text-[13px] font-bold text-ink shadow-tag">
                  {e.source
                    .split(" ")
                    .map((w) => w[0])
                    .join("")
                    .slice(0, 2)}
                </span>
                <div className="flex flex-col">
                  <span className="text-[17px] font-bold text-ink">{e.source}</span>
                  <span className="text-[15px] text-body">Published report, 2026</span>
                </div>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
