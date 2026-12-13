import Image from "next/image";
import { cn } from "@/lib/cn";

/**
 * Required on every panel that shows CoinGecko data (hackathon rule + CoinGecko attribution guide:
 * https://brand.coingecko.com/resources/attribution-guide). The mark is the official CoinGecko
 * symbol from the brand kit, unmodified, linked to the API page as the guide asks.
 */
export function CoinGeckoAttribution({ className }: { className?: string }) {
  return (
    <a
      href="https://www.coingecko.com/en/api"
      target="_blank"
      rel="noreferrer"
      className={cn(
        "inline-flex items-center gap-1.5 text-[12px] leading-4 text-muted transition-colors hover:text-ink",
        className,
      )}
    >
      <Image
        src="/logos/coingecko.svg"
        alt=""
        width={12}
        height={12}
        className="size-3"
        aria-hidden
      />
      Data by CoinGecko API
    </a>
  );
}
