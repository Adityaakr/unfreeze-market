import { Reveal } from "@/components/ui/reveal";
import { SectionHeader } from "@/components/ui/section";
import { Ticker } from "@/components/ui/ticker";
import { CoinGeckoAttribution } from "@/components/risk/coingecko-attribution";

/** Template "Integrations": two counter-scrolling tile rows. Tiles name the real endpoints and programs used. */
const COINGECKO = [
  { path: "/rwas/{id}", use: "wrapper tokens, perps OI" },
  { path: "/rwas/{id}/tickers", use: "every venue, 2% depth" },
  { path: "/derivatives", use: "equity perps, basis, funding" },
  { path: "/pools/{pool}/ohlcv", use: "live Solana pool prices" },
  { path: "/trades/range", use: "every weekend swap" },
  { path: "/public_treasury/{id}", use: "coins per share" },
  { path: "/simple/price", use: "SOL, BTC, ETH legs" },
  { path: "WebSocket", use: "OnchainTrade, OHLCV" },
];

const SOLANA = [
  { path: "Kamino klend", use: "obligations, reserve oracle" },
  { path: "Jupiter Lend", use: "vault positions, oracle" },
  { path: "Token-2022", use: "scaled UI multiplier" },
  { path: "simulateTransaction", use: "every fix, before signing" },
  { path: "Jupiter Swap", use: "quotes at weekend depth" },
  { path: "Anchor gap-cover", use: "pool, series, policy (devnet)" },
  { path: "Solana Actions", use: "Blink to the prebuilt fix" },
];

function Tile({ path, use, accent }: { path: string; use: string; accent: "cg" | "sol" }) {
  return (
    <div className="mx-3 flex h-[90px] w-[230px] shrink-0 flex-col justify-center gap-1 rounded-card bg-off-white px-5">
      <span className="flex items-center gap-2">
        <span
          className={
            accent === "cg" ? "size-2 rounded-full bg-primary" : "size-2 rounded-full bg-sky"
          }
          aria-hidden
        />
        <span className="t-num truncate text-[14px] font-medium text-ink">{path}</span>
      </span>
      <span className="truncate text-[13px] text-muted">{use}</span>
    </div>
  );
}

export function DataSources() {
  return (
    <section id="data" className="scroll-mt-24 px-5 pb-20 md:px-[30px] md:pb-[100px] lg:pb-[140px]">
      <div className="mx-auto flex max-w-[1280px] flex-col gap-10 md:gap-[60px]">
        <SectionHeader
          tag="The data"
          title="Four CoinGecko datasets make one shadow price"
          lead="Token pools, cross-venue tickers, equity perps and public-treasury holdings, read on the server and settled against live Solana lending state."
        />
        <div className="flex flex-col gap-4">
          <Ticker durationSec={45}>
            {COINGECKO.map((t) => (
              <Tile key={t.path} {...t} accent="cg" />
            ))}
          </Ticker>
          <Ticker durationSec={45} reverse>
            {SOLANA.map((t) => (
              <Tile key={t.path} {...t} accent="sol" />
            ))}
          </Ticker>
        </div>
        <div className="grid gap-6 md:grid-cols-2">
          <Reveal className="flex flex-col gap-3 rounded-card border border-line p-6 md:p-8">
            <span className="flex items-center gap-2 text-[14px] text-muted">
              <span className="size-2 rounded-full bg-primary" /> Why CoinGecko
            </span>
            <h3 className="t-h4">The shadow price cannot exist without it</h3>
            <p className="t-body text-pretty">
              A liquidity-weighted median of every live price for the same share: Solana pools
              weighted by reserves, other venues by 2% depth, equity perps by open interest. Stale,
              anomalous and thin quotes are dropped, the band widens when sources disagree, and each
              price is graded A, B or C.
            </p>
            <CoinGeckoAttribution />
          </Reveal>
          <Reveal
            delay={0.1}
            className="flex flex-col gap-3 rounded-card border border-line p-6 md:p-8"
          >
            <span className="flex items-center gap-2 text-[14px] text-muted">
              <span className="size-2 rounded-full bg-sky" /> Why Solana
            </span>
            <h3 className="t-h4">Real loans, real transactions, a real program</h3>
            <p className="t-body text-pretty">
              It reads live Kamino and Jupiter Lend positions and their oracle accounts, builds
              repay transactions your own wallet signs after simulateTransaction passes, and settles
              weekend gap cover in an Anchor program on devnet.
            </p>
            <span className="text-[12px] text-muted">
              Mainnet reads only. Devnet for the cover program.
            </span>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
