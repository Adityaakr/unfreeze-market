import { cn } from "@/lib/cn";

/**
 * Required on every panel that shows CoinGecko data (hackathon rule + CoinGecko attribution guide:
 * https://brand.coingecko.com/resources/attribution-guide).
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
      <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden>
        <circle cx="12" cy="12" r="11" fill="#8DC63F" />
        <circle cx="12" cy="12" r="7.5" fill="#fff" />
        <circle cx="13.5" cy="10" r="2.2" fill="#0c0c0c" />
      </svg>
      Data by CoinGecko API
    </a>
  );
}
