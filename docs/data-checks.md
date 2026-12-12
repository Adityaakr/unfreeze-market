# Data checks (CoinGecko side)

Run on Sat 2026-12-12 at about 20:50 UTC, during the freeze, with the Analyst key. Rerun with
`pnpm --filter @unfreeze/engine data-checks` (needs `COINGECKO_API_KEY` in the environment). No raw
responses are committed; only the ids, mints and counts below.

## Summary

| Check                                                                                      | Result                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/rwas/list`                                                                               | Works. 1913 RWAs; each row is `{id, symbol, name, asset_type}`.                                                                                                                                                                                                                                                                                                                                                          |
| `/rwas/{id}?tokens=true&tokenized_market_data=true&perps_market_data=true`                 | Works. `tokens[]` has `id, symbol, name, platforms{chain: address}, issuer_details{id,name}, perps_market_data{volume_24h, open_interest_24h}`. Solana mints exist for NVDA, TSLA, SPY, QQQ and 13 more (table below).                                                                                                                                                                                                   |
| `/rwas/{id}/tickers?depth=true`                                                            | Works. 100 tickers a page (`page=2` for more; NVDA has 173). Fields: `coin_id` (wrapper), `market.identifier`, `last` (in the target unit, can be SOL), `converted_last.usd` (use this), `cost_to_move_up_usd` / `cost_to_move_down_usd` (2% depth), `bid_ask_spread_percentage`, `is_stale`, `is_anomaly`, `last_traded_at`, `target_coin_id`.                                                                          |
| `/rwas/{id}/market_chart?days=N`                                                           | Works. Keys `tokenized_prices`, `tokenized_market_caps`, `tokenized_total_volumes`, `[ms, value]` rows; hourly at 30 days.                                                                                                                                                                                                                                                                                               |
| `/derivatives?rwa_ids={id}&contract_type=perpetual`                                        | Works. Returns equity perps for all 17 stocks checked. Query one `rwa_id` per call: a comma list is capped at 100 rows in total. Fields: `market, symbol, index_id, rwa_id, exchange_id, price` (string), `index` (number), `basis, spread, funding_rate, open_interest` (number or null), `volume_24h, last_traded_at` (unix s).                                                                                        |
| `/onchain/networks/solana/tokens/{mint}/pools`                                             | Works. Up to 20 pools; `attributes.reserve_in_usd` (string), `base_token_price_usd`, `quote_token_price_usd`, `relationships.base_token/quote_token.data.id` = `solana_<mint>`. The wrapper is not always the base token (for example `SI / NVDAx`, `STONK / SPYx`): pick the side whose id matches the mint.                                                                                                            |
| `/onchain/networks/solana/pools/{pool}/ohlcv/minute` and `/second`                         | Both work. `limit` up to 1000, `before_timestamp` for history, rows `[ts, o, h, l, c, volume_usd]`, newest first, sparse (no row for a minute with no trade). Minute history reaches at least Aug 2026; second history reaches at least the Nov 7 freeze.                                                                                                                                                                |
| `/onchain/networks/solana/pools/{pool}/trades/range`                                       | Works with **`from` and `to`** (unix seconds), not `from_timestamp`/`to_timestamp` (those return 400 "from must be earlier than to"). 100 trades a page, newest first. Paginate with `cursor=<meta.next_cursor>`; `page=2` is ignored and returns page 1 again. The Nov 7-9 weekend window returns trades. Each trade has `price_from_in_usd`, `price_to_in_usd`, `from_token_address`, `volume_in_usd`, `is_anomalous`. |
| `/public_treasury/forward-industries`                                                      | Works. `holdings[0]` = `{coin_id: "solana", amount: 8727694, amount_per_share: 0.11440154672958448}`, `m_nav: 0.4`, `total_asset_value_per_share_usd: 6.583`. Entity id is `forward-industries` (from `/entities/list`).                                                                                                                                                                                                 |
| `/simple/price?ids=solana,bitcoin,ethereum&vs_currencies=usd&include_last_updated_at=true` | Works.                                                                                                                                                                                                                                                                                                                                                                                                                   |

## Units: the xStocks multiplier

xStocks (`Xs...` mints, issuer xStocks) and Ondo (`...ondo`) are Token-2022 mints with the
`scaledUiAmountConfig` extension, read with `getAccountInfo` (jsonParsed):

| Mint                        | multiplier         | newMultiplier      | effective at                          |
| --------------------------- | ------------------ | ------------------ | ------------------------------------- |
| NVDAx `Xsc9qv...`           | 1.001701196801074  | 1.0028200945446666 | 1796175000 (2026-12-01, already live) |
| SPYx `XsoCS1...`            | 1.0057321559499792 | 1.007474126658766  | 1793454300 (already live)             |
| QQQx `Xs8S1u...`            | 1.0027250296551051 | 1.0034560758968376 | 1789858800 (already live)             |
| TSLAx `XsDoVf...`           | 1                  | 1                  | 0                                     |
| NVDAon `gEGtLT...`          | 1.0028331738274692 | same               | 1796173444                            |
| FWDI (Backpack) `FWDtiB...` | 1                  | 1                  | 0                                     |

The multiplier in force is `newMultiplier` once `now >= newMultiplierEffectiveTimestamp`, else
`multiplier` (the engine's `effectiveMultiplier`). Decimals: xStocks 8, Ondo 9, Backpack 6.

**Finding:** CoinGecko's onchain USD prices for these wrappers already track the per-share price.
At the check time the deepest pools sat at 0.997 (SPYx), 1.001 (QQQx), 0.999 (NVDAx) and 1.002
(TSLAx) of the perp index, while the multipliers are 1.0075, 1.0035, 1.0028 and 1. A raw-token
price would sit about one multiplier above the index. So CoinGecko quotes are treated as
UI-unit (per-share) prices and are **not** divided again. The engine still takes a price basis per
quote (`ui` or `raw`) and divides only `raw` quotes, for prices read straight from pool reserves
or from a lending oracle that prices raw tokens. The reconciliation at a regular-session close
(spec: within 0.2%) still has to run on Monday's session; this check was taken during the freeze.

Amounts: positions and instructions use raw amounts; UI amount = raw / 10^decimals × multiplier.

## Solana mints by stock

| RWA id                 | Symbol | Wrapper (issuer)            | Solana mint                                    |
| ---------------------- | ------ | --------------------------- | ---------------------------------------------- |
| nvidia                 | NVDA   | nvdax (xStocks)             | `Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh`  |
| nvidia                 | NVDA   | nvdaon (Ondo Finance)       | `gEGtLTPNQ7jcg25zTetkbmF7teoDLcrfTnQfmn2ondo`  |
| nvidia                 | NVDA   | nvda (Backpack Securities)  | `NVDAVuiB7hwd3m5Wa1JuHNovPaPG6BH1QNztbKFxNjv`  |
| nvidia                 | NVDA   | nvda (Securitize)           | `6yqHep7MGiy3tTkQv54BkjiATGdVszWZCp36j1VPCsF3` |
| tesla                  | TSLA   | tslax (xStocks)             | `XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB`  |
| tesla                  | TSLA   | tslaon (Ondo Finance)       | `KeGv7bsfR4MheC1CkmnAVceoApjrkvBhHYjWb67ondo`  |
| tesla                  | TSLA   | tsla (Backpack Securities)  | `TSLAqBbv4CNCnzWFeB7LmydAyEiNMJtve7DYKLpdK4S`  |
| tesla                  | TSLA   | tsla (Securitize)           | `HMgreFGFGZswE8L2zF2hNeWaSunwFAV93gWiTB9tjFUv` |
| spdr-s-p-500-etf-trust | SPY    | spyx (xStocks)              | `XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W`  |
| spdr-s-p-500-etf-trust | SPY    | spyon (Ondo Finance)        | `k18WJUULWheRkSpSquYGdNNmtuE2Vbw1hpuUi92ondo`  |
| spdr-s-p-500-etf-trust | SPY    | spy (Backpack Securities)   | `SPYBo66VJPFjh1pXMb9Le53kDYWTK1zzYVDeVRWtsbi`  |
| invesco-qqq-etf        | QQQ    | qqqx (xStocks)              | `Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ`  |
| invesco-qqq-etf        | QQQ    | qqqon (Ondo Finance)        | `HrYNm6jTQ71LoFphjVKBTdAE4uja7WsmLG8VxB8ondo`  |
| invesco-qqq-etf        | QQQ    | qqq (Backpack Securities)   | `QQQvDYxG7g11Rr4rnaJqDddmP9ocH74YhE3mDaG37R9`  |
| apple                  | AAPL   | aaplx (xStocks)             | `XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp`  |
| apple                  | AAPL   | aaplon (Ondo Finance)       | `123mYEnRLM2LLYsJW3K6oyYh8uP1fngj732iG638ondo` |
| apple                  | AAPL   | aapl (Backpack Securities)  | `AAPLEDt8RpzPgXyhvFzkMBofvFSQw9gpeMCoUdPdLnB8` |
| apple                  | AAPL   | aapl (Securitize)           | `3J7XcwApkHKUKnNL6bbrA5pmFhCKZ3RB9VG63aAukBzD` |
| alphabet-class-a       | GOOGL  | googlx (xStocks)            | `XsCPL9dNWBMvFtTmwcCA5v3xWPSMEBCszbQdiLLq6aN`  |
| alphabet-class-a       | GOOGL  | googlon (Ondo Finance)      | `bbahNA5vT9WJeYft8tALrH1LXWffjwqVoUbqYa1ondo`  |
| alphabet-class-a       | GOOGL  | googl (Backpack Securities) | `GooGLMvZtJZXHdNZy95RUrAMCCKxV6ghK3qE5ddBgVm5` |
| alphabet-class-a       | GOOGL  | googl (Securitize)          | `2qXFRgxeYUkc19JBAzRvZZReAhVTWFd31m9qM2C3a2GK` |
| amazon                 | AMZN   | amznx (xStocks)             | `Xs3eBt7uRfJX8QUs4suhyU8p2M6DoUDrJyWBa8LLZsg`  |
| amazon                 | AMZN   | amznon (Ondo Finance)       | `14Tqdo8V1FhzKsE3W2pFsZCzYPQxxupXRcqw9jv6ondo` |
| amazon                 | AMZN   | amzn (Backpack Securities)  | `AMZNw7cwU9L9c7ewZXxTws2PwQYxBGm2Rxg3FLDBJz9B` |
| amazon                 | AMZN   | amzn (Securitize)           | `8kVtvtb8cj512xeweEchkNVUccvcXq2Yo7CvDPZpytBP` |
| meta-platforms         | META   | metax (xStocks)             | `Xsa62P5mvPszXL1krVUnU5ar38bBSVcWAB6fmPCo5Zu`  |
| meta-platforms         | META   | metaon (Ondo Finance)       | `fDxs5y12E7x7jBwCKBXGqt71uJmCWsAQ3Srkte6ondo`  |
| meta-platforms         | META   | meta (Backpack Securities)  | `METAaH6MMZZgy2CTEJq3QdNi7AFVTV3NxHFBfFgLEDd`  |
| meta-platforms         | META   | meta (Securitize)           | `3jVWyof7Ks14Kpd4GmKk6c8ktErxPMEwD9XR2VfJKeu1` |
| microsoft              | MSFT   | msftx (xStocks)             | `XspzcW1PRtgf6Wj92HCiZdjzKCyFekVD8P5Ueh3dRMX`  |
| microsoft              | MSFT   | msfton (Ondo Finance)       | `FRmH6iRkMr33DLG6zVLR7EM4LojBFAuq6NtFzG6ondo`  |
| microsoft              | MSFT   | msft (Securitize)           | `6V4gLu7aC63e6CTEJXu71wtx5FMrZ3FQoST7UXXqgPuQ` |
| broadcom               | AVGO   | avgox (xStocks)             | `XsgSaSvNSqLTtFuyWPBhK9196Xb9Bbdyjj4fH3cPJGo`  |
| broadcom               | AVGO   | avgoon (Ondo Finance)       | `1FWZtdWN7y38BSXGzbs8D6Shk88oL9atDNgbVz9ondo`  |
| broadcom               | AVGO   | avgo (Backpack Securities)  | `AVGoo4BQGsEfAmu4HU2deZTaTmLoqB3q3EzKXqAANGYD` |
| palantir-technologies  | PLTR   | pltron (Ondo Finance)       | `HfsnTS5qtdStwec9DfBrunRqnAMYMMz1kjv9Hu9ondo`  |
| palantir-technologies  | PLTR   | pltrx (xStocks)             | `XsoBhf2ufR8fTyNSjqfU71DYGaE6Z3SUGAidpzriAA4`  |
| palantir-technologies  | PLTR   | pltr (Securitize)           | `hRhNSeHmMDuUntu44WSu5D25gy8R35ctw3UG3HeCHKi`  |
| palantir-technologies  | PLTR   | pltr (Backpack Securities)  | `PLTRu9F7TDWqMePPuRSopGFm2tQbrYtiJsFpHQJjafF`  |
| microstrategy          | MSTR   | mstrx (xStocks)             | `XsP7xzNPvEHS1m6qfanPUGjNmdnmsLKEoNAnHjdxxyZ`  |
| microstrategy          | MSTR   | mstron (Ondo Finance)       | `FSz4ouiqXpHuGPcpacZfTzbMjScoj5FfzHkiyu2ondo`  |
| microstrategy          | MSTR   | mstr (Backpack Securities)  | `MSTRdWXMeZxdE8osAQy3fA4rvTY5rgummDSMEx6U7Nz`  |
| coinbase               | COIN   | coinx (xStocks)             | `Xs7ZdzSHLU9ftNJsii5fCeJhoRWSC32SQGzGQtePxNu`  |
| coinbase               | COIN   | coinon (Ondo Finance)       | `5u6KDiNJXxX4rGMfYT4BApZQC5CuDNrG6MHkwp1ondo`  |
| coinbase               | COIN   | coin (Backpack Securities)  | `CoiNzDC8qN2NiBy4ExBPHyVRFNq8J3Pvubq4HurSiVNq` |
| circle-internet-group  | CRCL   | crclx (xStocks)             | `XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1`  |
| circle-internet-group  | CRCL   | crclon (Ondo Finance)       | `6xHEyem9hmkGtVq6XGCiQUGpPsHBaoYuYdFNZa5ondo`  |
| circle-internet-group  | CRCL   | crcl (Securitize)           | `8NxJNxfZKW2ST1ZmNbthRoHbXB9yB4Gi7V7vVV3KH38h` |
| circle-internet-group  | CRCL   | crcl (Backpack Securities)  | `CRCL4kkDNmBCRjfrKJGqSnx7UsboEnjFpTTEvs5KmNmi` |
| robinhood-markets      | HOOD   | hoodx (xStocks)             | `XsvNBAYkrDRNhA7wPHQfX3ZUXZyZLdnCQDfHZ56bzpg`  |
| robinhood-markets      | HOOD   | hoodon (Ondo Finance)       | `BVdXGvmgi6A9oAiwWvBvP76fyTqcCNRJMM7zMN6ondo`  |
| robinhood-markets      | HOOD   | hood (Backpack Securities)  | `HooDYv5RewLRiMLnEVq3VJqdqxhuE6c5eYvqejMC3e9A` |
| spdr-gold-shares       | GLD    | gldon (Ondo Finance)        | `hWfiw4mcxT8rnNFkk6fsCQSxoxgZ9yVhB6tyeVcondo`  |
| spdr-gold-shares       | GLD    | gldx (xStocks)              | `Xsv9hRk1z5ystj9MhnA7Lq4vjSsLwzL2nxrwmwtD3re`  |
| forward-industries     | FWDI   | fwdi (Backpack Securities)  | `FWDtiB5fXHdVAewPqvHPL2dh4aBC1C6GacQbePoQXKjz` |

Every wrapper's CoinGecko coin id (for example `nvidia-xstock`, `nvidia-ondo-tokenized-stock`) is
the `coin_id` that appears in `/rwas/{id}/tickers`.

## Equity perps by stock

`open_interest` is the sum over tickers with a value; null open interest counts as zero weight.

| RWA id                 | Perp tickers | Traded in last 10 min | Open interest (USD) |
| ---------------------- | ------------ | --------------------- | ------------------- |
| nvidia                 | 78           | 67                    | 1744.8M             |
| tesla                  | 71           | 62                    | 226.5M              |
| spdr-s-p-500-etf-trust | 59           | 50                    | 225.9M              |
| invesco-qqq-etf        | 65           | 58                    | 424.7M              |
| apple                  | 71           | 64                    | 283.1M              |
| alphabet-class-a       | 71           | 62                    | 671.2M              |
| amazon                 | 64           | 57                    | 72.7M               |
| meta-platforms         | 68           | 61                    | 129.5M              |
| microsoft              | 63           | 54                    | 84.1M               |
| broadcom               | 56           | 45                    | 59.7M               |
| palantir-technologies  | 60           | 52                    | 54.8M               |
| microstrategy          | 70           | 60                    | 179.7M              |
| coinbase               | 57           | 51                    | 40.0M               |
| circle-internet-group  | 66           | 62                    | 268.8M              |
| robinhood-markets      | 56           | 53                    | 41.4M               |
| spdr-gold-shares       | 6            | 3                     | 1.4M                |
| forward-industries     | 21           | 20                    | 10.0M               |

Perp prices agree tightly: of the 78 NVDA tickers, one (aqx_derivatives at 125.03 against a
127.97 median) sat more than 1% away. The weighted median and the open-interest cap handle it.

## Notes for other workers

- Liquidity: the deepest Solana pool per wrapper holds about $2M (NVDAx/USDC raydium-clmm
  `49iMatQtoyabsYAQc8GafVq6aeBFVDxSRH44oiatyyw6` $2.36M, SPYx/USDC $1.88M, QQQx/USDC $2.31M,
  TSLAx/USDC $1.91M), then a tail of $20k-$500k pools. The $2M reserve cap binds only on the top pool.
- Forward Industries on Solana: CoinGecko lists only the Backpack wrapper
  `FWDtiB5fXHdVAewPqvHPL2dh4aBC1C6GacQbePoQXKjz`, with $41k in its largest pool. The Kamino Opening
  Bell FWDI mint is not in `/rwas/forward-industries`; the lending worker should report the mint it
  finds there. FWDI has 21 perp tickers ($10M OI), so its shadow price comes from perps plus the
  treasury model.
- Equity perps are live tickers only (no history), as the spec says. Replays use pool candles and
  trades; the recorder stores perps going forward.
- The xStocks NVDAx mint has a 1.0028 multiplier: a 0.28% unit error if ignored on amounts.
- Analyst key limits: 500 requests a minute. One `/derivatives` call per stock is needed.
