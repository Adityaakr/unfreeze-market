# Unfreeze

Weekend risk desk for stock-backed loans on Solana.

Live: **https://unfreeze-market.vercel.app** (works without a wallet; see [docs/deploy.md](docs/deploy.md)).

Lending markets on Kamino and Jupiter Lend hold Friday's stock price from Friday 20:00 ET to Sunday 20:00 ET while tokenized stocks and equity perps keep trading. Unfreeze shows a live CoinGecko-built shadow price next to the frozen oracle price, projects each loan at the unfreeze (T1 Sunday 20:00 ET, T2 Monday 09:30 ET), builds a one-signature fix, prices weekend gap cover settled by a devnet Anchor program, stresses whole markets for lenders and replays past weekends.

Built for the CoinGecko x Superteam "Long Tail" Solana hackathon, Trading & Financial Markets track.

## Repo layout

| Path                                          | What                                                                                   |
| --------------------------------------------- | -------------------------------------------------------------------------------------- |
| `apps/web`                                    | Next.js App Router site, app (`/app`) and API route handlers                           |
| `apps/recorder`                               | Minute recorder into Postgres                                                          |
| `packages/engine`                             | Pure functions: shadow price, simulator, fix sizing, cover pricing, US market calendar |
| `packages/coingecko`                          | Server-only CoinGecko Pro client                                                       |
| `packages/lending`                            | Kamino and Jupiter Lend readers and fix builders                                       |
| `programs/gap-cover`, `packages/cover-client` | Anchor devnet program and TS client                                                    |
| `research`                                    | Replays, calibration, charts                                                           |
| `docs`                                        | Design system, decisions, per-area notes                                               |

## Setup

Requires Node 22 and pnpm 10.

```sh
pnpm install
cp .env.example apps/web/.env.local   # fill in COINGECKO_API_KEY etc.
pnpm dev                              # http://localhost:3000
```

`pnpm build`, `pnpm typecheck`, `pnpm lint` and `pnpm test` run across the workspace.

## How CoinGecko API is used

CoinGecko supplies every market price in Unfreeze; Solana supplies every loan. The shadow price, the
number the whole product is built on, is a liquidity-weighted median of CoinGecko equity perps
(`/derivatives?rwa_ids=`), RWA venue tickers (`/rwas/{id}/tickers`), Solana pools (onchain pools
and OHLCV) and, for treasury companies, `/public_treasury` × live coin prices. It cannot exist
without those datasets. The live app lists every endpoint with a sanitised live sample at
[/app/coingecko](https://unfreeze-market.vercel.app/app/coingecko).

- **Asset pages** (`/app/asset/TSLAx`): RWA aggregate and every wrapper with issuer and mint, equity
  perps with OI-weighted funding and basis, Solana pools, 15-minute pool candles across the weekend
  with the oracle freeze shaded, recent and live swaps, holders and distribution, treasury holdings,
  news.
- **Markets** (`/app/markets`): all 13 collateral stocks from one `/rwas/markets` call, with logos,
  changes and 7-day sparklines.
- **Live**: CoinGecko's WebSocket (OnchainTrade, OnchainSimpleTokenPrice) is bridged by the server to
  the browser as server-sent events (`/api/cg/stream`), with cached REST polling as fallback.
- **Context strip**: `/simple/price`-style coin prices, `/global`, tokenized-stock categories and
  trending categories on every market screen.
- **Key and budget**: the key lives only in server env vars. Every web read goes through one cache
  with request de-duplication and stale-while-revalidate; route responses carry CDN cache headers.
  The recorder (300 req/min) and the web app (150 req/min) share the Analyst plan's 500 req/min
  under separate limiters. Missing data renders a dash. Scores, grades, weighted funding and the
  shadow price are ours, not CoinGecko fields, and every panel carries "Data by CoinGecko API".

| Endpoint                                                                               | What it powers                                                                                                                                                                                                      | Screens                       | Called by     | Web cache |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- | ------------- | --------- |
| `/rwas/{id}?tokens=true&tokenized_market_data=true&perps_market_data=true`             | Every wrapper of a stock (xStocks, Ondo, bStocks…) with issuer and mint per chain, the aggregate tokenized price, 24h range, perp volume and open interest. Gives the asset page its header, issuer table and logo. | Asset, Desk                   | recorder, web | 2 min     |
| `/rwas/markets?ids={13 stocks}&sparkline=true&price_change_percentage=1h,24h,7d`       | All 13 collateral stocks in one call: logo, aggregate tokenized price, market cap, volume, 1h/24h/7d change and a 7-day sparkline. The Markets table and the Desk logos.                                            | Markets, Desk                 | web           | 2 min     |
| `/rwas/{id}/tickers?depth=true`                                                        | Every CEX and DEX market for the wrappers: last price, volume, spread, 2% depth, stale and anomaly flags. Venue quotes in the shadow price.                                                                         | Desk, Asset                   | recorder      | —         |
| `/rwas/{id}/market_chart?days=7`                                                       | Hourly aggregate tokenized price for the last week: the asset chart's background line across the weekend.                                                                                                           | Asset, Replay                 | web           | 10 min    |
| `/rwas/list`                                                                           | Maps each stock ticker to its RWA id.                                                                                                                                                                               | Setup                         | recorder      | —         |
| `/derivatives?rwa_ids={id}&contract_type=perpetual`                                    | Equity perps by venue: price, index, basis, funding rate, open interest and last trade. The heaviest input to the weekend shadow price, and the funding/basis table on the asset page.                              | Desk, Asset, Position         | recorder, web | 1 min     |
| `/onchain/networks/solana/tokens/{mint}/pools`                                         | The Solana pools for each wrapper with reserves, 24h volume and buy/sell counts: the top-pools table and the pool picked for minute candles.                                                                        | Asset, Desk                   | recorder, web | 2 min     |
| `/onchain/networks/solana/pools/multi/{pools}`                                         | Price and reserves of up to 30 pools per call: pool quotes in the shadow price.                                                                                                                                     | Desk                          | recorder      | —         |
| `/onchain/networks/solana/pools/{pool}/ohlcv/minute?aggregate=15`                      | 15-minute candles of the deepest Solana pool across the weekend, drawn over the frozen oracle with the freeze window shaded.                                                                                        | Asset                         | web           | 2 min     |
| `/onchain/networks/solana/tokens/{mint}/trades`                                        | The last 300 swaps across every pool of the wrapper: the recent-trades table and the opening frame of the live trade ticker.                                                                                        | Asset, Desk                   | web           | 30 s      |
| `/onchain/networks/solana/pools/{pool}/trades/range`                                   | Every swap in a past weekend window, for replays and the gap calibration.                                                                                                                                           | Replay, Cover                 | recorder      | —         |
| `/onchain/networks/solana/tokens/{mint}/info`                                          | Token logo, GT score, holder count and distribution, mint and freeze authority: the token facts card.                                                                                                               | Asset                         | web           | 30 min    |
| `/onchain/networks/solana/tokens/multi/{mints}`                                        | Names, logos and prices for up to 30 mints at once: every token logo in the app.                                                                                                                                    | Desk, Position, Asset, Lender | web           | 60 min    |
| `/onchain/networks/solana/tokens/{mint}/top_holders`                                   | The largest holders of the collateral mint, with their share and value: how concentrated the collateral is.                                                                                                         | Asset, Lender                 | web           | 30 min    |
| `/onchain/simple/networks/solana/token_price/{mints}`                                  | Price, 24h change, reserve and last trade time for every wrapper mint in one call.                                                                                                                                  | Desk                          | recorder, web | 30 s      |
| `/public_treasury/{entity_id}`                                                         | Holdings, amount per share, mNAV and asset value per share for Strategy, Forward Industries and Galaxy: the treasury model of the shadow price and the treasury card.                                               | Desk, Asset                   | recorder, web | 15 min    |
| `/simple/price?ids=bitcoin,solana,ethereum,usd-coin`                                   | The coin leg of a treasury company's shadow value, and the market strip.                                                                                                                                            | Desk, Asset, Everywhere       | recorder, web | 30 s      |
| `/coins/markets?ids=bitcoin,solana,ethereum,usd-coin,kamino,jupiter-exchange-solana`   | Prices, 24h change and logos of the coins in the market strip, plus the Kamino and Jupiter logos beside loans.                                                                                                      | Desk, Everywhere              | web           | 2 min     |
| `/coins/{id}`                                                                          | Wrapper metadata, links and supply, shown as a live sample here (asset descriptions come from onchain token info).                                                                                                  | CoinGecko                     | web           | 60 min    |
| `/coins/categories`                                                                    | Market cap and 24h change of Tokenized Stocks, xStocks, Ondo and RWA categories: the tokenization context strip.                                                                                                    | Desk, Everywhere              | web           | 10 min    |
| `/global`                                                                              | Total crypto market cap and 24h change, beside the tokenized-stock share.                                                                                                                                           | Everywhere                    | web           | 5 min     |
| `/search/trending`                                                                     | Trending categories, filtered to tokenized stocks and RWAs when they trend.                                                                                                                                         | Desk                          | web           | 10 min    |
| `/news?coin_id={wrapper}`                                                              | Headlines and guides tagged with the wrapper: the asset page news list.                                                                                                                                             | Asset                         | web           | 15 min    |
| `/coins/{id}/market_chart/range`                                                       | Coin prices over past weekends for the treasury model replay.                                                                                                                                                       | Replay                        | recorder      | —         |
| `wss://stream.coingecko.com/v1 · OnchainTrade, OnchainSimpleTokenPrice, CGSimplePrice` | Live swaps and token prices for the shadow-price inputs, bridged to the browser as server-sent events (/api/cg/stream) so the key stays on the server.                                                              | Desk, Asset                   | recorder, web | —         |
| `/key`                                                                                 | Monthly credits used and left: the budget meter on this page and the recorder's credit floor.                                                                                                                       | CoinGecko                     | recorder, web | 2 min     |

Details: [docs/coingecko.md](docs/coingecko.md).

## How Solana is used

_To be completed._

Unfreeze measures risk; it is not financial advice.
