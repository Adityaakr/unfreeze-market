# Track record

The shadow price scored as a forecast of the lending oracle's first print after a weekend freeze,
on every weekend since the xStocks reserves opened on Kamino (July 2025), plus tonight's called shot
as held-out data. The judge is the oracle's own print on chain, not our data. From the same band
comes a weekend-safe LTV per stock, checked against the loans that were really liquidated.

```sh
pnpm track-record                                     # = node --env-file-if-exists=.env research/scripts/track-record.ts
node research/scripts/track-record.ts snapshot-loans   # save the recorder's loans (run before the cut-off)
```

Output: [`research/out/track-record.json`](../research/out/track-record.json), the compact copy the
app reads ([`apps/web/src/data/track-record.json`](../apps/web/src/data/track-record.json)), and
[`research/charts/track-record.svg`](../research/charts/track-record.svg). Scoring math:
[`packages/engine/src/track.ts`](../packages/engine/src/track.ts) (tests in
`packages/engine/test/track.test.ts`). The CoinGecko key is needed only on a cache miss.

## With perps: the record of the price we publish

The live price is mostly perps. The exchanges serve their own hourly candles, so past weekends can be
rescored with the price the product publishes. The rules were pushed to GitHub before the first run
(commit `639d372`, [results-protocol.md](results-protocol.md)).

```sh
pnpm results:check      # recomputes every figure below from the committed rows, no network, no key
node --env-file-if-exists=.env research/scripts/perp-record.ts      # rebuilds the rows from source
```

Dataset: [`research/out/perp-record.json`](../research/out/perp-record.json). Judge: Kamino's first
print, as below. Rows: stock-weekends with at least one perp venue. Brackets are 95% intervals that
resample whole weekends.

| Price taken before the open (Mon 09:00 ET) | Stock-weekends | Closer than Friday's price | Average miss, ours / Friday | 95% band held |
| ------------------------------------------ | -------------- | -------------------------- | --------------------------- | ------------- |
| **Our price has moved 1% or more**         | 288            | **81.6%** (76-87%)         | **1.32% / 2.83%**           | 90.9%         |
| Every stock-weekend                        | 588            | 71.3% (66-76%)             | 1.11% / 1.92%               | 92.3%         |

| Price taken at the Sunday lock (19:15 ET) | Stock-weekends | Closer than Friday's price | Average miss, ours / Friday | 95% band held |
| ----------------------------------------- | -------------- | -------------------------- | --------------------------- | ------------- |
| Our price has moved 1% or more            | 157            | 61.8% (52-72%)             | 2.42% / 2.98%               | 88.5%         |
| Every stock-weekend                       | 493            | 59.0% (53-65%)             | 1.73% / 1.94%               | 90.5%         |

- **The 80% bar is still missed** on every stock-weekend, at both times. The 95% band meets its bar
  at both. The first row is above 80%, but the bar was set for all rows, so it is not a pass.
- **"Our price has moved 1% or more" is known before the print.** It is the rule a user would act on.
  At 0.5%, 2% and 3% the share closer before the open is 77%, 85% and 87%.
- **Known only afterwards:** when the print itself moved 1% or more, our price was closer on 87.1% of
  349 stock-weekends before the open, and 65.2% of 293 at the Sunday lock.
- **Dollars.** Each reserve's deposits times the price error, added up over the 588 rows: $15.4M with
  Friday's price, $7.7M with ours. This is mispriced collateral value, not losses.
- **Against the official open** (added after the run): 81.8% closer (78-85%), median miss 0.26%
  against 0.99%.
- **Weekends:** closer on most stocks in 53 of 73, tied in 9, behind in 11. This counts all rows,
  including the first weekends, which have pool prices only.
- **Perps helped a little.** On the same rows the token-only price is closer on 70.4% before the open
  and 56.5% at the lock.
- **Two ideas did not help and are not used:** shrinking the price toward Friday's, and adding
  Nasdaq-100 futures. Neither beat the plain venue median on average miss at either time.
- **As an alarm it is noisy.** The price crossed 1% for two hours running on 396 stock-weekends and
  was right on 209 (53%). It warned of 60% of the 349 moves of 1% or more, a median 28.5 hours early.

**Example weekends, picked after the fact.** Best and worst by the rule in the protocol:

| Reopened    | Stocks closer | Median miss, ours / Friday |
| ----------- | ------------- | -------------------------- |
| 23 Nov 2026 | **10 of 10**  | 0.64% / 8.05%              |
| 27 Oct 2025 | **8 of 8**    | 0.56% / 2.17%              |
| 4 Aug 2025  | **8 of 8**    | 1.15% / 1.92% (pools only) |
| 25 Aug 2025 | 2 of 8        | 0.70% / 0.56%              |
| 30 Mar 2026 | 2 of 10       | 0.67% / 0.44%              |
| 12 Jan 2026 | 1 of 8        | 0.61% / 0.47%              |

The best weekends had large moves. The worst had small ones, and there the median miss was 0.14 to
0.23 points worse than Friday's price.

**One loan, hour by hour.** Kamino loan `H3PyTc8j...` ($2,854 of debt) was liquidated at 09:30:02 ET
on 9 Nov 2026. At the frozen price its health read 1.03 all weekend. At our price it first fell under
1 on Sunday at 19:00 ET, and stayed under from 22:00 ET, 11.5 hours before the liquidation.

Limits: perp weights use each venue's recent daily volume, because open interest has no history. Pool
weights use today's reserves. Binance and Bybit join only in 2026, and SPY's perps start in February 2026. The bands on the app's live rows still come from the token-only errors below.

## The token-only history (published 13 Dec 2026)

The rest of this page is the first version of the record, from Solana pool prices only.

### Pass bar and result

Set before the backtest: the shadow price beats the Friday close on at least 80% of stock-weekends,
and its 95% band covers between 90% and 97% of prints (`PASS_BAR`).

Kamino xStocks market, 73 weekends, 10 stocks (`headline` in the dataset, run 13 Dec 2026):

| Forecast taken                       | Stock-weekends | Median abs error, shadow | Median abs error, Friday close | Shadow closer | 95% band coverage | CRPS shadow / Friday close / close + gap history |
| ------------------------------------ | -------------- | ------------------------ | ------------------------------ | ------------- | ----------------- | ------------------------------------------------ |
| At the cut-off (Sun 19:00 ET candle) | 661            | 1.16%                    | 1.18%                          | 54.0%         | 90.3% (502/556)   | 1.26 / 1.88 / 1.40                               |
| Before the open (Mon 09:00 ET)       | 664            | 0.69%                    | 1.19%                          | 68.4%         | 93.1% (525/564)   | 0.84 / 1.88 / 1.40                               |

**The bar is missed.** Coverage lands inside 90-97% at both horizons, but the token-only shadow price
is closer than the Friday close on 54% of stock-weekends at the cut-off and 68% before the open, not
80%. Its errors are smaller on average (mean absolute error 1.65% vs 1.80% at the cut-off) and its
distribution scores better than the Friday close with ten years of gap history (CRPS 1.26 vs 1.40),
because it moves on the weekends that move. On a quiet weekend the Friday close is as good a guess.

Judged by the official regular-session open instead of the oracle print, the same rows give 49.6% at
the cut-off and 73.0% before the open (`judgeOfficialOpen`). Kamino's hourly sample can land up
to 90 minutes after the open, so part of each error is early trading, which neither forecast saw.

Sentora xStocks (3 stocks, 14 weekends, a robustness check): 73.8% at the cut-off (band 78.6%,
33/42), 90.5% before the open (band 42/42).

## Method

- **Rows.** Every weekend and long weekend since 2025-06-30 (`closures` in `research/scripts/gaps.ts`)
  for each stock with a reserve in Kamino's xStocks market (NVDA, TSLA, SPY, QQQ, GOOGL, AAPL, MSTR,
  HOOD, CRCL, META) and in Sentora's (NVDA, SPY, QQQ). FWDI (treasury model) has no token pools to
  score.
- **Judge: the first print.** Kamino's reserve history (`/kamino-market/{market}/reserves/{reserve}/metrics/history`,
  hourly `assetPriceUSD`, the price the reserve used). Frozen price = the Saturday-noon value, with
  every value from Saturday 00:00 ET to the cut-off within 0.25% of it (Kamino's own refreshes
  wobble by up to 0.1%). Print = the first sample that ends after the 09:30 ET open: the 09:00 ET
  sample (Kamino labels the hour's start; the value is read once inside it, near :45 in December 2026) if it has left the frozen
  price by more than 0.3%, else the 10:00 ET sample. The 08:00 ET sample drifts by up to 0.2% before
  the open; taking the first value that differs at all picked those drifts, not the reopen.
- **Ratios.** Every price is divided by the frozen price (`y = print / frozen`), so the Token-2022
  multiplier cancels.
- **Shadow forecast (history).** The token-market proxy of `calibration.ts`: reserve-weighted (capped
  $2M) median of hourly closes across each wrapper's Solana pools (CoinGecko onchain OHLCV), as a
  ratio to the same proxy at the Friday close. Cut-off horizon: the candle ending Sunday 19:00 ET (the
  called shot locks at 19:15 ET). Pre-open horizon: the candle ending Monday 09:00 ET.
- **Friday close baseline.** The frozen oracle price itself, `f = 1`: the Friday close as the lending
  market holds it.
- **Perp-only baseline.** None in the history: CoinGecko keeps no perp history, and the recorder has
  stored perps only since Sat 12 Dec 21:06 UTC. Tonight it is the weighted median of the recorder's
  perp quotes at the cut-off minute (open interest capped at $20M, as the engine weighs them).
- **Errors.** `ln(print / forecast)`. "Closer" = `|shadow error| < |Friday close error|`, strict.
- **95% band.** `forecast x exp(sigma x z)` at the 2.5% and 97.5% quantiles of `z`, the standardized
  errors `ln(y / f) / sigma` of every stock-weekend that closed **before** this one (expanding window,
  all stocks pooled, xStocks market, same horizon; built once 100 earlier rows exist, so the first
  ~10 weekends score error only). `sigma` = std of the stock's weekend gaps before this weekend
  (`research/out/gaps.json`). Nothing is fit on the weekend it scores.
- **CRPS** (`crpsEnsemble`, in % log points, lower is better): the shadow's band distribution, the
  Friday close as a point (CRPS = absolute error), and the Friday close spread by the stock's own
  earlier weekend gaps.

## Weekend-safe LTV

`weekend-safe LTV = liquidation LTV x min(1, band low / frozen price)` (`weekendSafeLtv`). A loan at
or under it at the frozen price stays under its liquidation LTV unless the print lands below the
95% band. With mixed collateral only the stock's share `s` of collateral moves:
`liqLtv x (1 - s + s x min(1, band low / frozen))`. It never loosens the market's own limit.

Per stock (`byStock.cutoff[T].ltv`): the market's max and liquidation LTV, the median and lowest
safe LTV over the scored weekends, and how often the print fell under the band low (a loan at the
safe LTV would have crossed liquidation): NVDA 2 of 59, TSLA 1 of 59, SPY 2 of 59, QQQ 2 of 59, AAPL
0 of 58, GOOGL 5 of 59, MSTR 5 of 59, HOOD 3 of 59, META 4 of 42, CRCL 1 of 43. The app shows it live
on the asset page and the Lender view: `liquidation LTV x min(1, shadow x exp(sigma x z_2.5%) / oracle)`,
grey at grade C. Each market's own limits: Kamino's from its reserve history, Jupiter Lend's from
`api.jup.ag/lend/v1/borrow/vaults` (`collateralFactor`, `liquidationThreshold`), in `ltvByMarket`.
On 13 Dec every market's max LTV sat under its weekend-safe LTV (NVDA on Kamino xStocks: max 55%,
safe 62.5%), so a loan opened at the limit would have cleared this band; the margin is thinnest on
SPY and QQQ in Kamino xStocks (max 73% and 70%, safe 74% and 71%).

Where it shows: the Called-shot page's Track record section
(`apps/web/src/components/calledshot/track-record.tsx`, this weekend scored live from
`/api/forecast/reconcile` against the history's bands), the asset page's Weekend-safe LTV panel
and the Lender view's Safe LTV column (`apps/web/src/lib/track.ts`).

## Bad debt avoided (recorded loans)

Every NVDAx-backed Kamino loan with hourly rows (`research/out/kamino-nvdax-loans.json`), at its
last hourly state before the print, restated at the print with only the NVDAx leg moving, with and
without being held to its weekend-safe LTV. Liquidatable = LTV at the print over its liquidation
LTV; bad debt = debt x (1 - 1 / LTV) once LTV passes 1.

| Weekend           | Market  | Loans | Over the safe LTV | Liquidatable at print | Avoided by the safe LTV          | Bad debt at print |
| ----------------- | ------- | ----- | ----------------- | --------------------- | -------------------------------- | ----------------- |
| Nov 7-8, the drop | xStocks | 38    | 2 ($2.9k)         | 1 ($2.85k)            | 1 ($2.85k; $571 repaid, $76 fee) | $0                |
| Nov 7-8           | Sentora | 9     | 0                 | 0                     | 0                                | $0                |
| Nov 14-15         | both    | 48    | 0                 | 0                     | 0                                | $0                |
| Nov 23, the jump  | both    | 68    | 0                 | 0                     | 0                                | $0                |

The one loan is `H3PyTc8j...` (docs/research.md), liquidated at 09:30:02 ET on 9 Nov. No recorded
weekend produced bad debt, so the bad debt avoided is $0; what the safe LTV avoids on this record is
one liquidation and its fee. Tonight the same check runs on every loan in the recorder's last
snapshot before the cut-off (`tonight.loans`).

## Tonight (held out)

`tonight` reads the locked forecast and its reconciliation (`research/out/forecast-<date>.json` and
`called-shot-<date>.json` once `research/scripts/forecast.ts verify|reconcile` has written them,
else the recorder's API) and scores each oracle row: shadow, Friday close and perp-only error, the
95% band from the history only (Jupiter Lend prints 45 minutes after the cut-off, so its rows use the
pre-open error history; Kamino prints at T2, about 14 hours later, so its rows use the cut-off one),
the forecast file's own source band (weighted 10th-90th percentile of quotes), CRPS, and the loan
check. Tonight's numbers never enter the history. Kamino rows fill in after T2 (Mon 14 Dec 09:30 ET).

Weekend of 12-13 Dec, Jupiter Lend (first prints 01:10-01:13 UTC, `research/out/called-shot-2026-12-14.json`):

| Stock | Frozen | Locked (shadow) | Perp-only | First print | Miss, shadow | Miss, Friday close | 95% band (history) | Quote band in the file |
| ----- | ------ | --------------- | --------- | ----------- | ------------ | ------------------ | ------------------ | ---------------------- |
| NVDA  | 128.14 | 128.27          | 128.27    | 129.01      | 0.58%        | 0.68%              | 124.17-133.21, in  | 128.15-128.30, out     |
| TSLA  | 351.30 | 351.98          | 351.98    | 353.61      | 0.46%        | 0.66%              | 339.96-366.48, in  | out                    |
| SPY   | 708.09 | 709.47          | 709.47    | 710.49      | 0.14%        | 0.34%              | 700.79-719.69, in  | out                    |
| QQQ   | 642.28 | 643.54          | 643.54    | 645.27      | 0.27%        | 0.46%              | 634.62-654.06, in  | out                    |

The locked price was closer than the Friday close on 4 of 4 and tied perp-only on 4 of 4 (it was 98%
perps by weight, so the weighted medians coincide). All four prints landed inside the history's 95%
band and above the file's quote band (the 10th-90th percentile spread of quotes at the lock), which
measures disagreement between venues, not forecast error. Four rows from one evening; they do not
change the backtest verdict. Kamino rows print at T2.

## Caveats

- **Sample.** 73 weekends; observations within a weekend move together (one market), so the
  effective sample is closer to 73 than to 661. Per-stock coverage rests on 42-59 weekends.
- **Token-only history.** The history scores the token-market proxy; the live shadow price is 90%+
  perps by weight since the recorder started. Tonight is the first weekend scored with perps.
- **Hourly judge.** Kamino's history is hourly, so the print is the price up to 90 minutes after
  the open. Jupiter Lend's feed (T1, Sunday 20:00 ET) has no history before 6 Dec; only tonight scores it.
- **Kamino only, two markets.** Opening Bell (FWDI) and Jupiter Lend vaults are not in the history.
- **Loans.** Per-loan history exists only for NVDAx-backed Kamino loans in the three November
  windows; other stocks' loans before 12 Dec are not recorded.

Measures risk; not financial advice. The shadow price, bands, scores and LTVs are Unfreeze's
computations; pool data by CoinGecko API, prints from Kamino and Solana.
