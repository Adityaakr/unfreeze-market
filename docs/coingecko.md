# CoinGecko in Unfreeze

How the web app uses the CoinGecko API (the recorder side is in docs/recorder.md). The endpoint
list lives in code, `packages/coingecko/src/catalog.ts`, and renders at `/app/coingecko` with live
sanitised samples and at README "How CoinGecko API is used".

## Pieces

| Path                                  | What                                                                                                                                                                                                                                                 |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/coingecko/src/endpoints.ts` | Typed adapters: RWA (`/rwas/{id}`, `/rwas/markets`, tickers, market_chart), derivatives, onchain pools/OHLCV/trades/token info/tokens multi/top holders/token price, treasury, simple price, coins, markets, categories, global, trending, news, key |
| `packages/coingecko/src/views.ts`     | Pure mappers to view models (`mapRwa`, `summarizePerps`, `mapPools`, `mapCandles`, `mapTrades`, `mapTokenInfo`, `mapHolders`, `mapTreasury`, `mapNews`); missing fields are null                                                                     |
| `packages/coingecko/src/cache.ts`     | `TtlCache`: TTL, request de-duplication, stale-while-revalidate, stale cap, eviction, hit stats                                                                                                                                                      |
| `packages/coingecko/src/protocol.ts`  | WebSocket channel shapes and commands, without a socket (used with Node 22's built-in WebSocket)                                                                                                                                                     |
| `packages/coingecko/src/sanitize.ts`  | `sanitizeSample` (cuts arrays, strings, depth; strips key-like fields) and `assertNoKey`                                                                                                                                                             |
| `apps/web/src/lib/cg/server.ts`       | One client per process at `CG_WEB_RATE_PER_MIN` (default 150), shared cache, call log                                                                                                                                                                |
| `apps/web/src/lib/cg/asset-data.ts`   | Asset bundle, each section cached and failing on its own                                                                                                                                                                                             |
| `apps/web/src/lib/cg/market.ts`       | Market rows (`/rwas/markets`), logos, context strip                                                                                                                                                                                                  |
| `apps/web/src/lib/cg/stream.ts`       | WebSocket hub → listeners; REST snapshot and fallback                                                                                                                                                                                                |
| `apps/web/src/lib/cg/assets.ts`       | The 13 collateral stocks: ticker, symbol, RWA id, Solana mint, wrapper coin id, treasury entity                                                                                                                                                      |

## Routes

| Route                                   | Returns                                                                                                                                                           | CDN cache       |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| `GET /api/cg/asset/{symbol}`            | RWA summary and wrappers, perps summary, pools, chart (15-min candles, hourly aggregate, freeze windows), trades, token facts, holders, treasury, news            | 30 s, swr 120 s |
| `GET /api/cg/market`                    | Coin strip, global, categories, trending RWA categories, 13 market rows, logos                                                                                    | 60 s, swr 300 s |
| `GET /api/cg/logos`                     | `{ TSLAx: url, TSLA: url, kamino, jupiter, usdc, sol, btc, eth }`                                                                                                 | 1 h             |
| `GET /api/cg/stream?assets=TSLAx,NVDAx` | Server-sent events `trade`, `price`, `status` (`ws` or `rest`); 50 s sessions, EventSource reconnects (Cloudflare build: one REST snapshot, reconnect after 30 s) | none            |
| `GET /api/cg/usage[?sample=id]`         | Catalog, budget, key credits, this instance's call stats and stream state; or one live sample                                                                     | none / 2 min    |

## Live stream

One CoinGecko WebSocket per server process subscribes to `OnchainTrade` for the deepest pools where
the stock is the base token (reserve ≥ $25k, three per asset) and `OnchainSimpleTokenPrice` for the
mints. Listeners only get events for their own pools and mints. The socket closes 90 s after the last
listener leaves and retries after 30 s on failure; while it is not live, each listener gets a cached
REST snapshot every 15 s. Set `CG_WEB_WS=0` to force REST.

## Budget

Analyst plan: 500 requests a minute, 500k credits a month. Recorder 300/min, web 150/min, 50 kept
free. Web TTLs: perps 60 s, trades 30 s, RWA/pools/candles/markets 2 min, categories/trending 10 min,
treasury/news 15 min, token info/holders 30 min, logos 1 h. Cold asset page ≈ 10 calls; warm 0.

## Tests

`pnpm --filter @unfreeze/coingecko test`: an adapter test per endpoint (URL, query, header), mapper
tests on real response shapes, cache and sanitiser tests, catalog checks.
