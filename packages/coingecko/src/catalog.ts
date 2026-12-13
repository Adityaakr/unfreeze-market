/**
 * Every CoinGecko endpoint Unfreeze calls, what it powers, who calls it and how often.
 * The "How we use CoinGecko" page and the README section are generated from this list.
 */
export type Caller = "recorder" | "web";

export interface CatalogEntry {
  id: string;
  group:
    | "Tokenized stocks"
    | "Equity perps"
    | "Solana onchain"
    | "Treasury companies"
    | "Coins and market"
    | "Live stream"
    | "Account";
  path: string;
  plan: "All" | "Paid" | "Analyst+";
  powers: string;
  screens: string[];
  callers: Caller[];
  /** How long the web app caches it, seconds (0 = not cached by the web app). */
  ttlSec: number;
  /** Recorder cadence in words, when the recorder calls it. */
  cadence?: string;
  docs: string;
}

const DOCS = "https://docs.coingecko.com/reference";

export const CATALOG: CatalogEntry[] = [
  {
    id: "rwa",
    group: "Tokenized stocks",
    path: "/rwas/{id}?tokens=true&tokenized_market_data=true&perps_market_data=true",
    plan: "Paid",
    powers:
      "Every wrapper of a stock (xStocks, Ondo, bStocks…) with issuer and mint per chain, the aggregate tokenized price, 24h range, perp volume and open interest. Gives the asset page its header, issuer table and logo.",
    screens: ["Asset", "Desk"],
    callers: ["recorder", "web"],
    ttlSec: 120,
    cadence: "every minute in the freeze, every 5 min otherwise",
    docs: `${DOCS}/rwas-id`,
  },
  {
    id: "rwas-markets",
    group: "Tokenized stocks",
    path: "/rwas/markets?ids={13 stocks}&sparkline=true&price_change_percentage=1h,24h,7d",
    plan: "Paid",
    powers:
      "All 13 collateral stocks in one call: logo, aggregate tokenized price, market cap, volume, 1h/24h/7d change and a 7-day sparkline. The Markets table and the Desk logos.",
    screens: ["Markets", "Desk"],
    callers: ["web"],
    ttlSec: 120,
    docs: `${DOCS}/rwas-markets`,
  },
  {
    id: "rwa-tickers",
    group: "Tokenized stocks",
    path: "/rwas/{id}/tickers?depth=true",
    plan: "Paid",
    powers:
      "Every CEX and DEX market for the wrappers: last price, volume, spread, 2% depth, stale and anomaly flags. Venue quotes in the shadow price.",
    screens: ["Desk", "Asset"],
    callers: ["recorder"],
    ttlSec: 0,
    cadence: "every minute in the freeze",
    docs: `${DOCS}/rwas-id-tickers`,
  },
  {
    id: "rwa-chart",
    group: "Tokenized stocks",
    path: "/rwas/{id}/market_chart?days=7",
    plan: "Paid",
    powers:
      "Hourly aggregate tokenized price for the last week: the asset chart's background line across the weekend.",
    screens: ["Asset", "Replay"],
    callers: ["web"],
    ttlSec: 600,
    docs: `${DOCS}/rwas-id-market-chart`,
  },
  {
    id: "rwas-list",
    group: "Tokenized stocks",
    path: "/rwas/list",
    plan: "Paid",
    powers: "Maps each stock ticker to its RWA id.",
    screens: ["Setup"],
    callers: ["recorder"],
    ttlSec: 0,
    cadence: "at start",
    docs: `${DOCS}/rwas-list`,
  },
  {
    id: "derivatives",
    group: "Equity perps",
    path: "/derivatives?rwa_ids={id}&contract_type=perpetual",
    plan: "All",
    powers:
      "Equity perps by venue: price, index, basis, funding rate, open interest and last trade. The heaviest input to the weekend shadow price, and the funding/basis table on the asset page.",
    screens: ["Desk", "Asset", "Position"],
    callers: ["recorder", "web"],
    ttlSec: 60,
    cadence: "every minute in the freeze",
    docs: `${DOCS}/derivatives-tickers`,
  },
  {
    id: "token-pools",
    group: "Solana onchain",
    path: "/onchain/networks/solana/tokens/{mint}/pools",
    plan: "All",
    powers:
      "The Solana pools for each wrapper with reserves, 24h volume and buy/sell counts: the top-pools table and the pool picked for minute candles.",
    screens: ["Asset", "Desk"],
    callers: ["recorder", "web"],
    ttlSec: 120,
    cadence: "every 30 min (pool discovery)",
    docs: `${DOCS}/top-pools-contract-address`,
  },
  {
    id: "pools-multi",
    group: "Solana onchain",
    path: "/onchain/networks/solana/pools/multi/{pools}",
    plan: "All",
    powers: "Price and reserves of up to 30 pools per call: pool quotes in the shadow price.",
    screens: ["Desk"],
    callers: ["recorder"],
    ttlSec: 0,
    cadence: "every minute in the freeze",
    docs: `${DOCS}/pools-addresses`,
  },
  {
    id: "pool-ohlcv",
    group: "Solana onchain",
    path: "/onchain/networks/solana/pools/{pool}/ohlcv/minute?aggregate=15",
    plan: "All",
    powers:
      "15-minute candles of the deepest Solana pool across the weekend, drawn over the frozen oracle with the freeze window shaded.",
    screens: ["Asset"],
    callers: ["web"],
    ttlSec: 120,
    docs: `${DOCS}/pool-ohlcv-contract-address`,
  },
  {
    id: "token-trades",
    group: "Solana onchain",
    path: "/onchain/networks/solana/tokens/{mint}/trades",
    plan: "Paid",
    powers:
      "The last 300 swaps across every pool of the wrapper: the recent-trades table and the opening frame of the live trade ticker.",
    screens: ["Asset", "Desk"],
    callers: ["web"],
    ttlSec: 30,
    docs: `${DOCS}/token-trades-contract-address`,
  },
  {
    id: "pool-trades-range",
    group: "Solana onchain",
    path: "/onchain/networks/solana/pools/{pool}/trades/range",
    plan: "Analyst+",
    powers: "Every swap in a past weekend window, for replays and the gap calibration.",
    screens: ["Replay", "Cover"],
    callers: ["recorder"],
    ttlSec: 0,
    cadence: "research backfill",
    docs: `${DOCS}/pool-trades-contract-address-range`,
  },
  {
    id: "token-info",
    group: "Solana onchain",
    path: "/onchain/networks/solana/tokens/{mint}/info",
    plan: "All",
    powers:
      "Token logo, GT score, holder count and distribution, mint and freeze authority: the token facts card.",
    screens: ["Asset"],
    callers: ["web"],
    ttlSec: 1800,
    docs: `${DOCS}/token-info-contract-address`,
  },
  {
    id: "tokens-multi",
    group: "Solana onchain",
    path: "/onchain/networks/solana/tokens/multi/{mints}",
    plan: "All",
    powers: "Names, logos and prices for up to 30 mints at once: every token logo in the app.",
    screens: ["Desk", "Position", "Asset", "Lender"],
    callers: ["web"],
    ttlSec: 3600,
    docs: `${DOCS}/tokens-data-contract-addresses`,
  },
  {
    id: "top-holders",
    group: "Solana onchain",
    path: "/onchain/networks/solana/tokens/{mint}/top_holders",
    plan: "Analyst+",
    powers:
      "The largest holders of the collateral mint, with their share and value: how concentrated the collateral is.",
    screens: ["Asset", "Lender"],
    callers: ["web"],
    ttlSec: 1800,
    docs: `${DOCS}/top-token-holders-token-address`,
  },
  {
    id: "token-price",
    group: "Solana onchain",
    path: "/onchain/simple/networks/solana/token_price/{mints}",
    plan: "All",
    powers: "Price, 24h change, reserve and last trade time for every wrapper mint in one call.",
    screens: ["Desk"],
    callers: ["recorder", "web"],
    ttlSec: 30,
    cadence: "every minute in the freeze",
    docs: `${DOCS}/onchain-simple-price`,
  },
  {
    id: "public-treasury",
    group: "Treasury companies",
    path: "/public_treasury/{entity_id}",
    plan: "All",
    powers:
      "Holdings, amount per share, mNAV and asset value per share for Strategy, Forward Industries and Galaxy: the treasury model of the shadow price and the treasury card.",
    screens: ["Desk", "Asset"],
    callers: ["recorder", "web"],
    ttlSec: 900,
    cadence: "every 15 min",
    docs: `${DOCS}/public-treasury-entity`,
  },
  {
    id: "simple-price",
    group: "Coins and market",
    path: "/simple/price?ids=bitcoin,solana,ethereum,usd-coin",
    plan: "All",
    powers: "The coin leg of a treasury company's shadow value, and the market strip.",
    screens: ["Desk", "Asset", "Everywhere"],
    callers: ["recorder", "web"],
    ttlSec: 30,
    cadence: "every minute",
    docs: `${DOCS}/simple-price`,
  },
  {
    id: "coins-markets",
    group: "Coins and market",
    path: "/coins/markets?ids=bitcoin,solana,ethereum,usd-coin,kamino,jupiter-exchange-solana",
    plan: "All",
    powers:
      "Prices, 24h change and logos of the coins in the market strip, plus the Kamino and Jupiter logos beside loans.",
    screens: ["Desk", "Everywhere"],
    callers: ["web"],
    ttlSec: 120,
    docs: `${DOCS}/coins-markets`,
  },
  {
    id: "coin",
    group: "Coins and market",
    path: "/coins/{id}",
    plan: "All",
    powers:
      "Wrapper metadata, links and supply, shown as a live sample here (asset descriptions come from onchain token info).",
    screens: ["CoinGecko"],
    callers: ["web"],
    ttlSec: 3600,
    docs: `${DOCS}/coins-id`,
  },
  {
    id: "categories",
    group: "Coins and market",
    path: "/coins/categories",
    plan: "All",
    powers:
      "Market cap and 24h change of Tokenized Stocks, xStocks, Ondo and RWA categories: the tokenization context strip.",
    screens: ["Desk", "Everywhere"],
    callers: ["web"],
    ttlSec: 600,
    docs: `${DOCS}/coins-categories`,
  },
  {
    id: "global",
    group: "Coins and market",
    path: "/global",
    plan: "All",
    powers: "Total crypto market cap and 24h change, beside the tokenized-stock share.",
    screens: ["Everywhere"],
    callers: ["web"],
    ttlSec: 300,
    docs: `${DOCS}/crypto-global`,
  },
  {
    id: "trending",
    group: "Coins and market",
    path: "/search/trending",
    plan: "All",
    powers: "Trending categories, filtered to tokenized stocks and RWAs when they trend.",
    screens: ["Desk"],
    callers: ["web"],
    ttlSec: 600,
    docs: `${DOCS}/trending-search`,
  },
  {
    id: "news",
    group: "Coins and market",
    path: "/news?coin_id={wrapper}",
    plan: "Analyst+",
    powers: "Headlines and guides tagged with the wrapper: the asset page news list.",
    screens: ["Asset"],
    callers: ["web"],
    ttlSec: 900,
    docs: `${DOCS}/news`,
  },
  {
    id: "coin-chart-range",
    group: "Coins and market",
    path: "/coins/{id}/market_chart/range",
    plan: "All",
    powers: "Coin prices over past weekends for the treasury model replay.",
    screens: ["Replay"],
    callers: ["recorder"],
    ttlSec: 0,
    cadence: "research backfill",
    docs: `${DOCS}/coins-id-market-chart-range`,
  },
  {
    id: "ws",
    group: "Live stream",
    path: "wss://stream.coingecko.com/v1 · OnchainTrade, OnchainSimpleTokenPrice, CGSimplePrice",
    plan: "Analyst+",
    powers:
      "Live swaps and token prices for the shadow-price inputs, bridged to the browser as server-sent events (/api/cg/stream) so the key stays on the server.",
    screens: ["Desk", "Asset"],
    callers: ["recorder", "web"],
    ttlSec: 0,
    cadence: "continuous in the freeze",
    docs: "https://docs.coingecko.com/websocket",
  },
  {
    id: "key",
    group: "Account",
    path: "/key",
    plan: "All",
    powers:
      "Monthly credits used and left: the budget meter on this page and the recorder's credit floor.",
    screens: ["CoinGecko"],
    callers: ["recorder", "web"],
    ttlSec: 120,
    cadence: "every 10 min",
    docs: `${DOCS}/api-usage`,
  },
];

/** Rate budget: the Analyst plan allows 500 requests a minute, shared by every caller. */
export const BUDGET = {
  planPerMinute: 500,
  recorderPerMinute: 300,
  webPerMinute: 150,
  headroomPerMinute: 50,
  monthlyCredits: 500_000,
} as const;
