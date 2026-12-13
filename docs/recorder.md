# Recorder

`apps/recorder` stores, every minute of the weekend freeze, everything Unfreeze needs to rebuild a
shadow price and a loan's health later: every shadow-price input quote, the price each lending
market is using, and every open loan in the stock markets. `packages/coingecko` is the
server-only CoinGecko Pro client it uses.

- Live: https://recorder-production-0e34e716.up.railway.app (status page), `/health`, `/status`
- Railway project `unfreeze`, service `recorder` and a `Postgres` database, production environment.
- Started recording Sat 12 Dec 2026 21:06 UTC, inside the first weekend freeze (before T1 =
  Mon 14 Dec 01:00 UTC and T2 = Mon 14 Dec 14:30 UTC).

## What it records

| Every  | What                                                                                                                                                                                                                                                                                                     | Source                                                       |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| tick   | RWA tickers for each asset: price per share, 2% depth both sides, spread, volume, last trade, stale and anomaly flags                                                                                                                                                                                    | `/rwas/{id}/tickers?depth=true`                              |
| tick   | Equity perps for each asset: price, index, basis, funding, open interest, volume, last trade                                                                                                                                                                                                             | `/derivatives?rwa_ids={id}&contract_type=perpetual`          |
| tick   | Solana pools of every wrapper mint (reserve at or above $25k): price of the wrapper side, reserve, 5m/30m trade counts, volume                                                                                                                                                                           | `/onchain/networks/solana/pools/multi/{pools}`               |
| tick   | Onchain token price of every wrapper mint with total reserve and last trade time                                                                                                                                                                                                                         | `/onchain/simple/networks/solana/token_price/{mints}`        |
| tick   | Coin legs for treasury companies (BTC, SOL, ETH)                                                                                                                                                                                                                                                         | `/simple/price`                                              |
| tick   | Kamino oracle price for every stock reserve in xStocks, Sentora xStocks, Opening Bell and STRCx: the reserve's Scope price chain (feed and chain read from the reserve at offset 5112, prices from the Scope `OraclePrices` account), its crank time, and the reserve's cached price and slot in `extra` | klend Reserve and Scope accounts via `getMultipleAccounts`   |
| tick   | Jupiter Lend stock vault oracle price (raw, operate, liquidate), oracle timestamp, oracle sources, risk parameters                                                                                                                                                                                       | `GET lite-api.jup.ag/lend/v1/borrow/vaults`                  |
| tick   | Shadow price per asset (method `recorder-v1`), band, grade, source count, oracle price and gap                                                                                                                                                                                                           | computed, see below                                          |
| live   | Swaps on the deepest Solana pool of each asset (reserve at or above $250k), aggregated per pool per minute: count, volume, VWAP, last price, last trade time; pauses for the rest of the UTC day after `WS_DAILY_MSG_CAP` (100k) messages                                                                | WebSocket `OnchainTrade`                                     |
| 5 min  | Treasury companies: amount per share, m_nav, asset value per share                                                                                                                                                                                                                                       | `/public_treasury/{entity}`                                  |
| 10 min | Kamino open loans (obligations with a borrow) in the four markets: deposits, borrows, values, borrow limit and liquidation limit, revalued at the current reserve state                                                                                                                                  | klend Obligation accounts via `getProgramAccounts`           |
| 10 min | Token-2022 Scaled UI multiplier of every wrapper mint, with the pending multiplier and its effective time                                                                                                                                                                                                | mint accounts, jsonParsed                                    |
| 30 min | Jupiter Lend open loans in the 8 stock vaults (NVDAx, TSLAx, SPYx, QQQx against USDC and JupUSD)                                                                                                                                                                                                         | `@unfreeze/lending` `getJupiterVaultLoans` (lend-read)       |
| 30 min | Asset discovery: Solana wrapper mints per stock, their pools, CoinGecko's aggregate tokenized price                                                                                                                                                                                                      | `/rwas/{id}`, `/onchain/networks/solana/tokens/{mint}/pools` |
| hour   | CoinGecko credit usage                                                                                                                                                                                                                                                                                   | `/key`                                                       |

Assets (13): NVDA, TSLA, SPY, QQQ, AAPL, GOOGL, META, HOOD, CRCL, MSTR, FWDI, GLXY, STRC. They are
the stock collateral on Kamino and Jupiter Lend; the list is `ASSETS` in `apps/recorder/src/config.ts`.

A tick runs every minute from Friday 19:00 ET to Monday 10:30 ET (an hour either side of the
freeze and T2), and every 5 minutes otherwise (`OFF_HOURS_EVERY_MIN`). If the key's remaining
monthly credits fall below `CREDIT_FLOOR` (60k) it drops to the 5-minute cadence.

## Units (read this before using the numbers)

- `quotes.price_usd` is the price as the source quotes it. `quotes.multiplier` is the mint's Scaled
  UI multiplier where one applies (pools, token prices); tickers and perps leave it null.
- Kamino price is the Scope feed, not the reserve's cached `market_price_sf`: the cache only
  moves when a transaction refreshes the reserve, so an idle reserve keeps an old price for months
  (Opening Bell GLXY showed $21.05 from 8 Oct 2026 while Scope and the market said $9.3). A
  liquidation refreshes from Scope first. `extra.price_source` is `scope` or `reserve_cache`
  (fallback when the Scope read fails).
- An oracle not updated for 7 days (`isIdleOracle`) is never the reference oracle for the gap, and
  `guardGrade` sets grade C when |gap| > 25% with fewer than 5 sources.
- CEX/DEX tickers and perps quote per share. Lending oracles (Kamino reserve price, Jupiter vault
  oracle) price the raw token: divide by the mint multiplier for per share. Evidence: STRCx
  Kamino 102.48 against perps at 92.9 with multiplier 1.114.
- CoinGecko onchain pool prices are mixed: most deep xStocks pools sit at the per-share price
  (docs/data-checks.md), but STRCx pools sit at perp × 1.114 and the median SPYx pool about 0.9%
  above the perps. `recorder-v1` picks a basis per quote: raw when price / reference is closer to
  the multiplier than to 1, where the reference is the weighted median of perps and tickers.

## Shadow price `recorder-v1`

So every recorded minute has a number, the recorder computes a preliminary shadow price that
follows the spec. `@unfreeze/engine` is the reference implementation; recompute from `quotes`
with it for anything published. Rules: drop anomalous quotes, perps with no trade for 10
minutes, pools with no trade in 30 minutes or under $25k reserve, stale tickers. Weights: pool
reserve capped at $2M, ticker 2% depth (the smaller side) capped at $2M, perp open interest capped
at $20M. Weighted median, weighted 10th to 90th percentile band, grade A/B/C. Treasury model
(`O + a × (C_now − C_at_oracle_update)`, grade B) only when the market weight is under $250k.

## Schema

Migrations are in `apps/recorder/migrations` and apply at start.

| Table              | Grain                              | Key columns                                                                                                                                                                                                    |
| ------------------ | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ticks`            | one row per tick                   | `minute`, `mode`, `cg_calls`, `rpc_calls`, row counts, `errors`                                                                                                                                                |
| `assets`           | one row per asset                  | `rwa_id`, `kind`, `treasury_entity`, `solana_tokens`, `pools`                                                                                                                                                  |
| `quotes`           | one row per input quote per tick   | `asset`, `source` (ticker, perp, pool, token_price, coin, treasury, rwa_aggregate), `venue`, `instrument`, `price_usd`, `multiplier`, `weight_basis`, `weight_usd`, `observed_at`, `stale`, `anomaly`, `extra` |
| `oracle_prices`    | one row per reserve/vault per tick | `protocol`, `market`, `account`, `asset`, `mint`, `price` (raw token), `oracle_updated_at`, `slot`, `extra`                                                                                                    |
| `shadow_prices`    | asset × minute × method            | `price`, `band_low`, `band_high`, `grade`, `sources`, `oracle_price` (per share), `gap_pct`, `detail`                                                                                                          |
| `loans`            | one row per open loan per snapshot | `protocol`, `market`, `account`, `owner`, `collateral`, `debt`, `deposited_value_usd`, `debt_value_usd`, `liquidation_borrow_usd`, `extra`                                                                     |
| `mint_multipliers` | mint × refresh                     | `multiplier`, `new_multiplier`, `new_multiplier_effective_at`                                                                                                                                                  |
| `ws_trades_minute` | pool × minute                      | `trades`, `volume_usd`, `vwap_usd`, `last_price_usd`, `last_trade_at`                                                                                                                                          |
| `api_usage`        | hourly                             | `used`, `remaining`                                                                                                                                                                                            |

Kamino loan values are revalued each read (`repriceObligation` in `apps/recorder/src/sources/kamino.ts`):
an obligation stores values only as of its last refresh, which can be months old (13 Dec 2026:
stored xStocks deposits $19.62M against $16.54M now; Opening Bell debt $3.52M against $2.52M).
Collateral = cTokens x liquidity per cToken x the reserve's Scope price; debt = borrowed amount x
the reserve's cumulative borrow rate over the obligation's x price. Borrow and liquidation limits
keep their stored ratio to collateral. On 13 Dec 2026 the four markets' repriced debt matched
Kamino's reported totals within 0.012% and four sampled obligations matched Kamino's API to the
dollar. The stored values stay in `extra.stored` and each leg's `stored_market_value_usd`. Jupiter loan values use the
vault's oracle price in the debt token.

## Read API (no key needed, CORS open, read-only)

Base `https://recorder-production-0e34e716.up.railway.app`. Times accept ISO strings or unix seconds.

| Route                              | Returns                                                                         |
| ---------------------------------- | ------------------------------------------------------------------------------- |
| `/health`                          | `{ok, lastMinute, ageSec}`; 503 when no tick finished in 15 minutes             |
| `/status`                          | recorder state, recent ticks, 24h totals, credit usage, latest shadow per asset |
| `/api/latest`                      | latest shadow price, band, grade, oracle and gap per asset                      |
| `/api/shadow?asset=NVDA&from=&to=` | shadow series (default last 24h)                                                |
| `/api/oracle?asset=NVDA&from=&to=` | oracle price series per market                                                  |
| `/api/quotes?asset=NVDA&minute=`   | every input quote at a minute (default latest)                                  |
| `/api/loans?market=&protocol=`     | latest loan snapshot of each protocol, largest debt first                       |
| `/api/ticks?limit=60`              | tick log                                                                        |
| `/api/assets`                      | asset universe with mints and pools                                             |

Panels that show these numbers must carry "Data by CoinGecko API". The shadow price, band, grade
and gap are Unfreeze's computations, not CoinGecko fields.

## Run locally

```sh
pnpm install
createdb unfreeze
export COINGECKO_API_KEY=...            # server-only
export DATABASE_URL=postgres://localhost:5432/unfreeze
pnpm --filter @unfreeze/recorder once   # one tick, then exit (no WebSocket)
pnpm --filter @unfreeze/recorder start  # loop + API on :8080
```

Optional env: `SOLANA_RPC_URL` (default public mainnet RPC), `PORT`, `OFF_HOURS_EVERY_MIN` (5),
`LOANS_EVERY_MIN` (10), `JUP_LOANS_EVERY_MIN` (30), `CREDIT_FLOOR` (60000), `ENABLE_WS` (1),
`WS_MIN_RESERVE_USD` (250000), `WS_DAILY_MSG_CAP` (100000), `POOL_MIN_RESERVE_USD` (25000),
`CG_RATE_PER_MIN` (300).

Deploy: `railway up -s recorder` from the repo root (builds `apps/recorder/Dockerfile` through
`RAILWAY_DOCKERFILE_PATH`). `COINGECKO_API_KEY` and `DATABASE_URL` (`${{Postgres.DATABASE_URL}}`)
are set on the service. The database has no public proxy; other services read it through the API.

## Call budget

| Cadence                      | CoinGecko calls a minute                                                                          | A day       |
| ---------------------------- | ------------------------------------------------------------------------------------------------- | ----------- |
| Freeze window (every minute) | 13 tickers + 13 perps + ~4 pool batches + 1 token price + 1 coin price, about 32                  | about 46k   |
| Off hours (every 5 minutes)  | same per tick                                                                                     | about 9k    |
| Background                   | discovery about 60 every 30 min, treasury 3 every 5 min, `/key` hourly                            | about 4k    |
| WebSocket                    | `OnchainTrade` on the deepest pool per asset, 0.1 credit a message; capped at 100k messages a day | at most 10k |

One weekend window (about 63 hours) costs about 125k credits; a weekday about 13k. The key has
500k a month. The spec's "12 assets about 35k calls a day" covers tickers and perps only; pools
here are polled over REST every minute as well as streamed. The client caps itself at
`CG_RATE_PER_MIN` (300) against the plan's 500 a minute, and retries 429/5xx with backoff.
