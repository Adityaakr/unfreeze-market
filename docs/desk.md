# Desk and Position screens

`/app/desk`, `/app/desk/[asset]` and `/app/position` in `apps/web`, with their route handlers. Server
code lives in `apps/web/src/lib/desk/` (all `server-only`); UI in `src/components/{desk,position,wallet}`.

## Markets layout

`/app/desk` (`DeskView`): a centred title and one search that filters stocks or, given a Solana
address, opens that wallet's loans (`/app/position?wallet=`); the Assets / Lender risk switch; three
highlights (widest gap on a stock with loans, the stock with most loans slipping at the shadow
price, T1 and T2 countdowns on a freeze track); tabs by kind and protocol; one sortable table:
oracle, shadow price with grade, gap, 24h change and 7-day line and 24h volume (CoinGecko
`/rwas/markets`), loans at the shadow price. Phones get one card per stock.

`/app/desk/[asset]`: breadcrumb, the shadow price large with its gap to the frozen oracle, one chart
with range pills (Freeze: shadow, band and oracle from the recorder; 2D, 5D, 10D: deepest Solana
pool candles and the tokenized aggregate from CoinGecko, freeze windows shaded), a side panel of
sources by kind (perps, venues, pools) and the lending markets, then every source with its weight.

## Data flow (live mode)

| Number                                                             | Where it comes from                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shadow price, band, grade, source mix, per-source weights          | Recorder `/api/quotes?asset=` (CoinGecko perps, RWA tickers, Solana pools, every minute), recomputed with `@unfreeze/engine` `computeShadowPrice` (ticker depth capped at $2M like the recorder). Falls back to the recorder's `recorder-v1` value when the market weight is under $250k (treasury model) or no quote survives.                                                                                                                                                                                                                                                                                                                     |
| Oracle price per market, last price change, freeze/lag mode        | Recorder `/api/oracle?asset=` over the last 40 minutes (the same Kamino Scope feeds and Jupiter Lend vaults, read each minute; idle oracles skipped), cached 60 s. Last change = the first minute at the latest price; unchanged for the whole window counts as frozen with the change time unknown. Mode = engine `oracleMode(lastPriceChange)`: frozen when unchanged 30+ min inside the freeze, lag mode when still moving. With `ORACLE_SOURCE=chain` (Vercel build only) the server reads `@unfreeze/lending` `readOracleSnapshot()` from chain instead (~15 s cold, cached 5 min; a page waits at most 6 s and shows the recorder meanwhile). |
| T1, T2, freeze start                                               | Engine `checkpoints()` (holiday-aware calendar).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Loans of a wallet                                                  | `@unfreeze/lending` `getKaminoWalletLoans` + `getJupiterWalletLoans` (cached 60 s per wallet). On the Cloudflare build: Kamino loans from the recorder's loan snapshot (`src/lib/desk/recorder-loans.ts`), with a notice (docs/deploy.md).                                                                                                                                                                                                                                                                                                                                                                                                          |
| Health now / at shadow / conservative, liquidation price, distance | Engine `viewLoan` with stock legs in shares (`priceUsd / multiplier`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| P(liquidated at T1), P(by T2)                                      | Engine `liquidationZ` + `probabilityBelow` on `research/out/error-distribution.json` (copied to `src/data/`), per checkpoint; σ from its `sigmaByStock`. Shown with `sampleSize[b]` and `weekends[b]` and the Student-t fit.                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Cost if liquidated                                                 | Engine `liquidationCost`: Kamino close factor 20%, bonus 5% (reserve min; up to 10%); Jupiter Lend penalty 3%, whole debt. Concession from a live Jupiter `/swap/v2/build` quote for selling the seized stock, against the shadow price.                                                                                                                                                                                                                                                                                                                                                                                                            |
| Expected loss, fixes, act-when                                     | Engine `expectedLoss`, `sizeFixes` (target 1.25 at the band low), `shouldAct`. Grade C or a missing shadow gives no advice.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

Every number carries a `Provenance` (formula, inputs, source endpoint, time) and opens a `NumberDrawer`.

## Routes (server-only; the CoinGecko key never leaves the server, and the Desk does not need it)

| Route                             | Returns                                                                                              |
| --------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `GET /api/desk?mode=live\|demo`   | `DeskData`: clock, one `DeskRow` per asset                                                           |
| `GET /api/desk/[asset]?mode=`     | `AssetDetail`: row, every source with weight and age, shadow/oracle series                           |
| `GET /api/position?wallet=&mode=` | `PositionData`: each stock-backed loan as a `LoanView`; without `wallet`, usage and the demo wallets |

Types: `apps/web/src/lib/desk/types.ts`. The Fix screen is linked as `/app/fix?wallet=<owner>&loan=<loan id>`.

## Demo mode

`uf_mode` cookie (`live` default, `demo`), or `?mode=`. The toggle sits in each screen header. Demo
reads `src/data/demo/snapshot.json`: derived numbers recorded from the live routes on Sat 12 Dec 2026
mid-freeze, for 13 assets and the real wallets in `src/lib/desk/wallets.ts` (from docs/lending.md).
If live reads fail, the screens fall back to the snapshot with a notice. Re-record:

```sh
pnpm --filter @unfreeze/web dev            # in one shell
node apps/web/scripts/demo-snapshot.mjs http://localhost:3000
```

## Build note

apps/web builds with webpack (`next dev --webpack`, `next build --webpack`): `@unfreeze/lending`
imports its TS files with `.js` extensions, which Turbopack does not resolve; `next.config.ts` maps
`.js` to `.ts` and keeps the Kamino/Jupiter SDKs external on the server (wasm and optional modules).

## Tests

```sh
pnpm --filter @unfreeze/web exec playwright install chromium
pnpm --filter @unfreeze/web test:e2e                         # starts next dev on :3200
E2E_BASE_URL=https://unfreeze-market.vercel.app pnpm --filter @unfreeze/web test:e2e
E2E_LIVE=0 pnpm --filter @unfreeze/web test:e2e              # demo only
```

Desktop (1440) and phone (Pixel 7) projects: rows, both prices, drawers, attribution, asset sources,
position health/ladder/odds/cost/rule/Fix link, bad-address and demo-limit errors, live reads, and a
check that `/api/desk` never carries a CoinGecko key.
