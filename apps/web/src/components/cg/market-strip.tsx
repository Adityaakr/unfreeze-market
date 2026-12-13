import { CoinGeckoAttribution } from "@/components/risk";
import { compactUsd } from "@/lib/cg/format";
import { cn } from "@/lib/cn";
import { loadMarketContext } from "@/lib/cg/market";
import { fmtUsd } from "@/lib/format";
import { Change } from "./change";
import { TokenLogo } from "./token-logo";

const SHORT: Record<string, string> = {
  "tokenized-stock": "Tokenized stocks",
  "xstocks-ecosystem": "xStocks",
  "ondo-tokenized-assets": "Ondo tokenized",
  "tokenized-exchange-traded-funds-etfs": "Tokenized ETFs",
  "real-world-assets-rwa": "RWA",
};

/**
 * Market context strip: crypto majors, total market, and the tokenized-stock categories that frame
 * the loans on Solana. Server component; cached CoinGecko reads (see lib/cg/market.ts).
 */
export async function MarketStrip({ className }: { className?: string }) {
  const m = await loadMarketContext();
  if (!m.enabled || (m.coins.length === 0 && m.categories.length === 0)) return null;
  return (
    <section
      aria-label="Market context"
      data-testid="market-strip"
      className={cn("rounded-card border border-line bg-white", className)}
    >
      <div className="flex items-center gap-6 overflow-x-auto px-4 py-3 text-[13px] [scrollbar-width:none]">
        {m.coins.map((c) => (
          <div key={c.id} className="flex shrink-0 items-center gap-2">
            <TokenLogo src={c.image} symbol={c.symbol} size={18} />
            <span className="font-medium text-ink">{c.symbol}</span>
            <span className="t-num text-body">
              {fmtUsd(c.price, c.price !== null && c.price < 10 ? 4 : 2)}
            </span>
            <Change pct={c.change24h} className="text-[12px]" />
          </div>
        ))}
        {m.global && (
          <div className="flex shrink-0 items-center gap-2 border-l border-line-2 pl-6">
            <span className="text-muted">Crypto market</span>
            <span className="t-num text-ink">{compactUsd(m.global.marketCap)}</span>
            <Change pct={m.global.change24h} className="text-[12px]" />
          </div>
        )}
        {m.categories.map((c, i) => (
          <div
            key={c.id}
            className={cn(
              "flex shrink-0 items-center gap-2",
              i === 0 && "border-l border-line-2 pl-6",
            )}
          >
            <span className="text-muted">{SHORT[c.id] ?? c.name}</span>
            <span className="t-num text-ink">{compactUsd(c.marketCap)}</span>
            <Change pct={c.change24h} className="text-[12px]" />
          </div>
        ))}
        {m.trendingCategories.length > 0 && (
          <div className="flex shrink-0 items-center gap-2 border-l border-line-2 pl-6">
            <span className="text-muted">Trending</span>
            {m.trendingCategories.map((t) => (
              <span
                key={t.name}
                className="rounded-pill bg-soft-2 px-2 py-0.5 text-[12px] text-ink"
              >
                {t.name}
              </span>
            ))}
          </div>
        )}
        <CoinGeckoAttribution className="ml-auto shrink-0 pl-6" />
      </div>
    </section>
  );
}
