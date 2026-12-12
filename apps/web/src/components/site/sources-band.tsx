import { Ticker } from "@/components/ui/ticker";
import { Reveal } from "@/components/ui/reveal";

/**
 * Template "Brand Section" (logo marquee). Unfreeze has no customers to show, so the band lists
 * the real data sources and integrations the product reads, as text wordmarks.
 */
const SOURCES = [
  { name: "CoinGecko API", glyph: "◉" },
  { name: "Solana", glyph: "≋" },
  { name: "Kamino", glyph: "◆" },
  { name: "Jupiter Lend", glyph: "◐" },
  { name: "Chainlink feeds", glyph: "⬡" },
  { name: "xStocks", glyph: "✕" },
  { name: "Anchor", glyph: "⚓" },
  { name: "Jupiter Swap", glyph: "⇄" },
];

export function SourcesBand() {
  return (
    <section className="px-5 py-20 md:px-[30px] md:py-[100px] lg:py-[140px]">
      <div className="mx-auto flex max-w-[1280px] flex-col items-center gap-10">
        <Reveal>
          <p className="text-center text-[20px] leading-7 font-medium text-ink md:text-[22px]">
            Built on data and programs you can check yourself
          </p>
        </Reveal>
        <Ticker durationSec={36}>
          {SOURCES.map((s) => (
            <span
              key={s.name}
              className="mx-6 inline-flex items-center gap-3 text-[24px] font-bold tracking-[-0.03em] whitespace-nowrap text-ink/85 md:mx-10 md:text-[26px]"
            >
              <span
                className="grid size-9 place-items-center rounded-full bg-ink text-[16px] text-white"
                aria-hidden
              >
                {s.glyph}
              </span>
              {s.name}
            </span>
          ))}
        </Ticker>
      </div>
    </section>
  );
}
