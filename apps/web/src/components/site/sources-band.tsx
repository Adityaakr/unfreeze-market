import Image from "next/image";
import { Ticker } from "@/components/ui/ticker";
import { Reveal } from "@/components/ui/reveal";

/**
 * Template "Brand Section" (logo marquee). Unfreeze has no customers to show, so the band lists
 * the real data sources and integrations the product reads, each with its official mark from the
 * project's own brand kit or repo (sources in docs/design-system.md, "Integration logos").
 */
const SOURCES = [
  { name: "CoinGecko API", logo: "/logos/coingecko.svg" },
  { name: "Solana", logo: "/logos/solana.svg" },
  { name: "Kamino", logo: "/logos/kamino.svg" },
  { name: "Jupiter Lend", logo: "/logos/jupiter.svg" },
  { name: "Chainlink feeds", logo: "/logos/chainlink.svg" },
  { name: "xStocks", logo: "/logos/xstocks.svg" },
  { name: "Anchor", logo: "/logos/anchor.svg" },
  { name: "Jupiter Swap", logo: "/logos/jupiter.svg" },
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
              <Image
                src={s.logo}
                alt=""
                width={36}
                height={36}
                className="size-9 shrink-0 object-contain"
                aria-hidden
              />
              {s.name}
            </span>
          ))}
        </Ticker>
      </div>
    </section>
  );
}
