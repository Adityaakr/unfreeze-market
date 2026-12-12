# Research: replays, gap distributions, calibration

Every number Unfreeze shows about past weekends comes from a script in `research/scripts/`. Each
script writes a JSON dataset to `research/out/` and charts to `research/charts/`, and each output
names the script that made it. The scripts run on Node 22 with no dependencies; raw API responses
are cached in `research/.cache/` (gitignored) and never committed. Only derived numbers are.

```sh
node research/scripts/gaps.ts                          # daily bars -> weekend gaps (no key)
node --env-file=.env research/scripts/<other>.ts       # CoinGecko-backed scripts need COINGECKO_API_KEY
```

## Daily stock bars

Provider: **Yahoo Finance chart API** (`query1.finance.yahoo.com/v8/finance/chart/{TICKER}`,
daily interval, split-adjusted open and close plus dividend events). Chosen because it is free,
needs no key, and carries dividend events, which the gap needs. Stooq's CSV download was the
first choice but now sits behind a browser proof-of-work check. Only gap ratios, dates and
statistics are committed; no raw prices are republished.

## Datasets

| File | Made by | What it holds | Used by |
|---|---|---|---|
| `research/out/calibration.json` | [`research/scripts/calibration.ts`](../research/scripts/calibration.ts) | Standardized shadow-vs-reference error distribution by hours to each checkpoint (T1, T2), sample sizes, median absolute error of shadow vs frozen price, leave-one-weekend-out reliability, per-weekend rows | Simulator probability model (F per bucket), Replay screen, "proof it works" table |
| `research/out/gaps.json` | [`research/scripts/gaps.ts`](../research/scripts/gaps.ts) | Ten years of closure gaps per covered stock (weekend, long weekend, midweek holiday), sigma, quantiles, Student-t fit, worst-5% mean, three largest drops and rises, and the pooled standardized distribution | Cover pricing (gap distribution, stress term, largest gaps), simulator (sigma), Cover screen histogram |

### `gaps.json`

- `stocks.<TICKER>`: `n`, `mean`, `sigma` (std of log gaps), `quantiles` (p1..p99 of log gaps),
  `tFit {df, loc, scale}`, `worst5pctMean`, `largestDrops[3]`, `largestRises[3]`, `sigmaLast2y`,
  `lowSample` (n < 100), `nByKind`, and `gaps` rows `[close, open, kind, logGap]` (`kind` W =
  weekend, L = long weekend, H = midweek holiday).
- `pooledStandardized`: every stock's weekend gaps divided by its own sigma, pooled.

Method:

1. A closure is any pair of consecutive trading days more than one calendar day apart.
2. `logGap = ln(open on the reopening day / (last close - dividend going ex that day))`. xStocks
   absorb dividends in their Scaled UI multiplier, so the lending price does not drop on the
   ex-date; the adjustment keeps a dividend from looking like a gap.
3. Summary statistics use weekend and long-weekend closures (the oracle freezes over both).
4. The Student-t fit is maximum likelihood (EM for location and scale over a df grid).

Covered stocks are those accepted as collateral in Kamino's xStocks, Sentora xStocks and Opening
Bell markets and in Jupiter Lend's stock vaults on 2026-12-13: NVDA, TSLA, SPY, QQQ, GOOGL, AAPL,
MSTR, HOOD, CRCL, META, FWDI. CRCL listed in June 2025, so it has under 100 weekends and is marked
`lowSample`.

### `calibration.json`

How the engine uses it: for a loan with liquidation price `p*`, shadow price `S` and `h` hours to
a checkpoint, `P(liquidated at the checkpoint) = F_b(ln(p*/S) / sigma)`, where `b` is the bucket
containing `h`, `F_b` is the empirical CDF given by `checkpoints.<T1|T2>.buckets[b].quantiles`
(99 values: index `i` is the `(i+1)%` quantile of z; interpolate between them, clamp at `min` and
`max`) and `sigma` is `meta.sigmaByStock[ticker]` (same as `gaps.json`). Show `n` and
`nWeekends` next to every probability; `lowSample` is true under 100 observations, and `tFit`
gives the Student-t to show beside it.

Method:

1. Shadow proxy: reserve-weighted (capped $2M) median of hourly closes across each wrapper's
   Solana pools (USDC, USDT, SOL, PYUSD, USDG quotes, reserve at least $25k), from CoinGecko pool
   OHLCV. A pool with no trade in the hour is stale. Token markets only, because equity perps have
   no history on CoinGecko.
2. Per share by construction: `S = C x token(t) / token(last session hour)`, `C` the Friday close.
   Multipliers and constant bases cancel.
3. Anomalies: a Hampel filter on each pool's candles drops single bad prints (a close more than
   max(3%, 5 MAD) from its neighbours' median). Weekends with no anchor, or with the token at the
   freeze more than 15% from the close, are listed in `excludedWeekends` (20 of 750, all in thin
   early pools).
4. References: T2 is the official Monday open. T1 is a proxy: the token price in the first hour
   after Sunday 20:00 ET, because historical overnight-session prints are not available. The live
   weekend run replaces the proxy with the oracle's own first price after T1.
5. `z = ln(R/S) / sigma_stock`; `h` counts from the end of the hourly candle.
6. Reliability: leave one weekend out, rebuild F from the other weekends, and count how often the
   realised z falls below the predicted p-quantile. Hourly observations inside one weekend are
   correlated, so the 90% interval is a weekend-block bootstrap and `nWeekends` is the effective
   sample.

Results (75 weekends, 10 xStocks, July 2025 to December 2026):

| Checkpoint | Hours to go | n | Weekends | Median abs error, shadow | Median abs error, frozen |
|---|---|---|---|---|---|
| T2 | 0-1 | 708 | 75 | 0.38% | 0.95% |
| T2 | 2-4 | 1411 | 75 | 0.54% | 0.95% |
| T2 | 8-16 | 5633 | 75 | 0.76% | 0.94% |
| T2 | 16-24 | 5562 | 75 | 0.96% | 0.95% |
| T2 | 36-48 | 8242 | 75 | 0.96% | 0.95% |
| T1 | 0-1 | 695 | 75 | 0.42% | 0.72% |
| T1 | 8-16 | 5485 | 75 | 0.55% | 0.73% |
| T1 | 24-36 | 8159 | 75 | 0.67% | 0.72% |

Reading: on a typical weekend the token-only shadow price is no better than the frozen price
until Monday's pre-market (16+ hours before T2 the two are level); it halves the error in the
final hours. Its value on a typical weekend is small; on a large weekend it is the only price
that moves (see the replays). Equity perps, which the live shadow price includes, are expected to
improve the early hours, and the live run measures that.

Reliability (leave-one-weekend-out): events predicted at 10% happened 10.2% of the time at T2
(90% interval 7.8-12.9%) and 10.3% at T1 (7.6-13.9%); at 2% they happened 2.1% and 2.4% of the
time. The full table is `reliability.<T1|T2>.levels`.

## Charts

| Chart | Made by |
|---|---|
| [`calibration-error.svg`](../research/charts/calibration-error.svg) | [`research/scripts/calibration.ts`](../research/scripts/calibration.ts) |
| [`calibration-reliability.svg`](../research/charts/calibration-reliability.svg) | [`research/scripts/calibration.ts`](../research/scripts/calibration.ts) |
| [`gaps-histograms.svg`](../research/charts/gaps-histograms.svg) | [`research/scripts/gaps.ts`](../research/scripts/gaps.ts) |
