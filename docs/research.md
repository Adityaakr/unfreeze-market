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
| `research/out/error-distribution.json` | [`research/scripts/calibration.ts`](../research/scripts/calibration.ts) | The same z distribution in `@unfreeze/engine`'s `ErrorDistribution` shape (`buckets: number[][]` over `HOUR_BUCKETS` [0,2) [2,6) [6,12) [12,24) [24,48) [48,inf)), per checkpoint, at most 500 quantile points per bucket, plus `sampleSize[]` and `weekends[]` | Simulator: `probabilityBelow(z*, h, checkpoints.T2)`; show `sampleSize[b]`, not the array length |
| `research/out/kamino-nvdax-loans.json` | [`research/scripts/kamino-loans.ts`](../research/scripts/kamino-loans.ts) | Every Kamino obligation that held NVDAx in November 2026 (1,577; 415 with debt), daily history, hourly rows in each event window, freeze-time actions, all 78 November liquidations on NVDAx loans (decoded on chain), nearest misses, Jupiter Lend NVDAx vault snapshot | Replay screen (loans), Lender view examples |
| `research/out/replays.json`, `research/out/replay-<id>.json` | [`research/scripts/replay.ts`](../research/scripts/replay.ts) | The three November Nvidia events: 5-minute timeline of shadow price, band, sources and the oracle price Kamino used; freeze start, end and step per Kamino market; lows by session; when the token market priced 25-100% of the Monday move; the five-minute pre-open move; NVDAx-backed loans | Replay screen |
| `research/out/track-record.json` | [`research/scripts/track-record.ts`](../research/scripts/track-record.ts) | The shadow price scored against each Kamino reserve's first print after every weekend since July 2025 (and tonight, held out): errors against the Friday close and perp-only, 95% band coverage, CRPS, weekend-safe LTV per stock, liquidations and bad debt avoided on recorded loans ([docs/track-record.md](track-record.md)) | Called-shot track record, asset page, Lender view |
| `research/out/perp-record.json` | [`research/scripts/perp-record.ts`](../research/scripts/perp-record.ts) | The same weekends rescored with perp candles from the exchanges, under rules published first ([results-protocol.md](results-protocol.md)): share closer, errors, bands, dollars mispriced, warning times, every weekend's outcome, one liquidated loan hour by hour | Called-shot track record |
| `research/out/market.json` | [`research/scripts/market.ts`](../research/scripts/market.ts) | Stock-backed loans on every chain by lender, tokenized-stock value, stock perp open interest and weekend volume, what on-chain finance pays for prices, risk work and cover, cited comparables, and the TAM, SAM, SOM and unit economics worked out from them ([docs/market.md](market.md)) | `/market`, the landing page |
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

Out-of-sample check (`outOfSample`): quantiles from each stock's weekends before the xStocks
launch (2025-06-30, about 448 weekends) applied to the 75 weekends since. Pooled over 750
stock-weekends, the 1%, 5% and 10% downside quantiles were breached 0.3%, 4.5% and 9.2% of the
time, so ten-year history prices downside cover about right in aggregate. Upside gaps were more
frequent than history implies (16% above the 90% quantile). Per stock it varies: MSTR (20% below
its 10% quantile) and FWDI (15%, its weekend sigma rose from 3.6% to 8.2% after its treasury
pivot) were under-predicted, AAPL and TSLA over-predicted. NVDA's weekend sigma rose from 2.3% to
3.8%. Cover pricing should weight recent weekends or use `sigmaLast2y` for those names.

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

## Replays of the November Nvidia events

Inputs: NVDAx Solana pool minute candles and trades (CoinGecko onchain), the price each Kamino
NVDAx reserve actually used, hour by hour (`assetPriceUSD` from Kamino's reserve history API),
daily bars, and NVDAx-backed Kamino loans (`kamino-nvdax-loans.json`). The shadow price here is
token markets only, because CoinGecko keeps no perp history; the live run records perps.

**Finding that changes the product: on Kamino the freeze runs to the Monday open, not to Sunday
20:00 ET.** In all three events both Kamino markets with an NVDAx reserve (xStocks and Sentora
xStocks) held one price from the Friday 16:00 ET hourly sample through Monday 08:00 ET (65
hours), and moved by the 09:00 ET sample (Sentora by 10:00 ET). So for Kamino loans the
checkpoint that matters is T2, and the overnight and pre-market sessions are priced while the
oracle is still frozen. The published 50-hour figure describes Morpho and Aave feeds.

### Nov 7-8, the drop (`replay-2026-11-07-drop.json`)

Question: how far below the frozen price did NVDAx-backed loans sit on Sunday, and what happened
at the unfreeze?

- NVDA closed Friday at 186.64 and opened Monday at 173.07: -7.27%. Kamino held 187.22.
- At T1 (Sunday 20:00 ET) the shadow price was 182.24, 2.7% below the frozen price. Its weekend
  low was 178.88 (Sunday 19:03 ET). Just before the open it was 173.42, 7.4% below the frozen
  price; the open was 0.2% from it, while the frozen price was 7.6% off.
- At the unfreeze the xStocks market stepped -5.7% (to 176.61 at the 09:00 ET sample), Sentora
  -7.4% (173.40 at 10:00 ET).
- During the freeze, NVDAx debt in the xStocks market rose from 35.8 to 137.2 tokens (borrowed
  on Saturday about 00:00-01:00 ET, while the frozen price sat above the market), and fell back
  after the open.
- **The Defiant's figure, reproduced on Solana:** "tokens had priced 80-88% of the drop at their
  lows". The NVDAx shadow price first priced 80% of the drop at 02:14 ET Monday, and its low
  before the pre-market (overnight session, Sunday 20:00 to Monday 04:00 ET) was 174.79, **87.3%
  of the drop**; the deepest single pool reached 93.8%. Over the weekend proper (to Sunday 20:00
  ET) the token market had priced only 57% (68% in the deepest pool). The 80-88% figure holds
  once the overnight session is included, which is exactly the window Kamino keeps frozen.
- **Loans.** 351 Kamino loans held NVDAx as collateral; the 47 with hourly rows (every loan with
  at least $10k of debt, plus liquidated and near-miss loans) carried $1.70M of debt. At T1 none
  was below health 1 at either price; $144k of debt sat on the watch list (health 1-1.15) at the
  shadow price. Just before the open one loan, `H3PyTc8j...` ($2.85k debt), was at health 0.98
  at the shadow price while the frozen oracle showed 1.03. **It was liquidated at 09:30:02 ET**, the
  moment Kamino priced again ($571 repaid, NVDAx seized), and again on Nov 10. That is the loan the
  shadow price flagged and the oracle hid. All 5 liquidations in the window came at or after the
  open; none during the freeze. The next nearest, `64ZEDtut...` ($2.3k), bottomed at 1.014.

### Nov 14-15, rally then reversal (`replay-2026-11-14-rally.json`)

Question: did the frozen price hide borrowing room, and was any of it drawn?

- NVDA closed Friday at 162.85 and opened Monday at 159.02 (-2.35%). Kamino held 162.92.
- The token market rallied to 167.18 on Sunday at 19:05 ET, 2.6% above the frozen price: the
  frozen price hid about 2.6% of collateral value (borrowing room). At T1 it was still 2.2% above.
  It then reversed to 155.76 (Monday 07:28 ET, 4.4% below the frozen price) and opened at 159.02.
- Kamino's feed did **not** step up into the rally: it stayed frozen through T1 and stepped down
  0.8% (xStocks) and 2.0% (Sentora) at the open. The Sunday room (shadow above the frozen price)
  could not be drawn on Kamino.
- **But room was drawn the other way: borrowing at a frozen price above the market.** During the
  freeze, NVDAx-collateral loans made 41 borrows ($172.8k) and 14 withdrawals ($19.5k). Most came
  on Monday between 04:28 and 04:48 ET, when the shadow price sat 1.3-1.8% below the frozen
  price: `D7BaC2Aw...` borrowed $85k (LTV 0.30 to 0.51 against a 0.55 limit) and `GrNfY8rR...`
  $50k (0.23 to 0.44). The price kept falling to 155.76 (3.8% below the frozen price) before the
  open. This is the stale-price borrowing the Lender view flags.
- Nearest miss: `BBgb9qZ2...` ($24.3k debt) touched health 0.998 at the shadow price, and its own
  Kamino LTV crossed the liquidation LTV on Saturday 20:00 ET (1.001), but it was not liquidated
  until Nov 18. One liquidation landed during the freeze (Saturday 20:02 ET, `64ZEDtut...`, $341),
  seizing AAPLx, not NVDAx: the other stock legs still move during the freeze.
- NVDAx debt in the xStocks market rose from 46.6 to 127.0 tokens during the freeze and was back
  at 52.1 by the open.

### Nov 23, the pre-open jump (`replay-2026-11-23-preopen.json`)

Question: how did loans holding NVDAx fare during the five-minute move?

- NVDA closed Friday at 125.53 and opened Monday at 167.04 (+33.1%). Kamino held 126.09.
- The shadow price moved from 136.24 to 159.63 between 08:55 and 09:00 ET (+17.2%), on 9,246
  trades and $2.23M volume in the deepest pool (NVDAx/USDC Raydium CLMM). This matches the
  reported $136 to $158 move.
- The xStocks market's oracle went from 126.09 to 158.17 in the same hour (it reads 158.17 at
  the 09:00 ET sample); Sentora stayed at 126.09 until the 10:00 ET sample (165.28).
- NVDAx collateral gained 25% (xStocks) to 31% (Sentora) in value at the step, so every loan
  holding NVDAx as collateral got safer: the nearest loan at the shadow price (`DehVvDzP...`, $3.9k)
  went from health 1.08 before the open to 1.14 after it. No loan was below 1 at either price at
  T1 or before the open. Only NVDAx debt was hurt: 4.06 tokens were borrowed in the xStocks market
  (about $512 at the frozen price, $642 after the step).
- The window's 39 liquidations ($1.9k repaid) came on Friday Nov 20 during market hours, when NVDA
  fell to about 125, plus one on Friday 22:55 ET (after the close) seizing HOODx. During the freeze 21 withdrawals
  ($37.5k) took NVDAx out at the frozen 126.09 while the shadow sat 1-8% higher, which cost those
  borrowers nothing; the risk ran the other way.

## Live weekend run, 11-14 Dec 2026

[`research/scripts/live-weekend.ts`](../research/scripts/live-weekend.ts) writes
`research/out/live-2026-12-11.json` and `research/charts/live-2026-12-11.svg` from the recorder's
read API (minute shadow prices with perps, tickers and pools, and every lending oracle), plus the
token-only proxy for the hours before the recorder started (Sat 12 Dec 21:06 UTC). Per asset it
reports each oracle's freeze and its first step after T1 and T2, the shadow range, and the forecast
error at 48, 24, 12, 6, 3, 1 and 0.25 hours before each checkpoint, with each z placed in the
calibration distribution (`forecastPercentile`). Loans come from
[`research/scripts/snapshot-live.ts`](../research/scripts/snapshot-live.ts), which samples the
recorder's latest loan snapshot every 10 minutes into `research/.cache/live/` (the API serves only
the latest snapshot): debt at risk, watch list and the five nearest loans per market 30 minutes
before and 2 hours after each checkpoint, and loans that repaid debt and lost collateral within
two hours of T1 or T2 (liquidation candidates, to confirm by transaction). The report states its
own status (`before T1` ... `complete`); the committed version is the one run after T2.

Interim, after T1 (run Mon 14 Dec 03:20 UTC): Jupiter Lend's stock vault oracles held one price
from the recorder's start through the weekend and stepped at 01:10-01:13 UTC, minutes after T1
(NVDAx +0.68%, TSLAx +0.66%, QQQx +0.46%, SPYx +0.34%). Kamino's stock reserves did not step at
T1, as in November: they stay frozen toward T2. At T1 every stock's forecast error from the shadow
price landed inside the calibrated 5-95% range at every horizon from 48 h to 15 minutes. No Kamino
loan repaid debt and lost collateral within two hours of T1 (no liquidation candidates).

### How the loans were found (`kamino-loans.ts`)

`getProgramAccounts` on the klend program (obligation size 3344, market at byte 32, NVDAx reserve
in a deposit slot at byte 96 + 136 x slot) gives current NVDAx holders; every other obligation in
both markets was checked through Kamino's per-obligation transaction list for NVDAx activity since
Nov 1 (Kamino clears an emptied slot and has no close instruction). History comes from Kamino's
obligation metrics history, which keeps hourly points for about 34 days: Nov 14-15 and Nov 23 are
observed hourly; Nov 7-8 is rebuilt hourly from daily snapshots, the loan's own transactions and
Kamino's hourly oracle (checked against observed hours on Nov 14-15: median LTV error 0.0001; ten
loans off by more than 0.03). Liquidations come from the per-obligation transaction lists and are
each confirmed by decoding the klend liquidate instruction on chain. Jupiter Lend exposes no
per-vault position history, so only a current snapshot of vaults 80 and 84 is kept.

## Charts

| Chart | Made by |
|---|---|
| [`calibration-error.svg`](../research/charts/calibration-error.svg) | [`research/scripts/calibration.ts`](../research/scripts/calibration.ts) |
| [`calibration-reliability.svg`](../research/charts/calibration-reliability.svg) | [`research/scripts/calibration.ts`](../research/scripts/calibration.ts) |
| [`replay-2026-11-07-drop.svg`](../research/charts/replay-2026-11-07-drop.svg) | [`research/scripts/replay.ts`](../research/scripts/replay.ts) |
| [`replay-2026-11-14-rally.svg`](../research/charts/replay-2026-11-14-rally.svg) | [`research/scripts/replay.ts`](../research/scripts/replay.ts) |
| [`replay-2026-11-23-preopen.svg`](../research/charts/replay-2026-11-23-preopen.svg) | [`research/scripts/replay.ts`](../research/scripts/replay.ts) |
| [`gaps-histograms.svg`](../research/charts/gaps-histograms.svg) | [`research/scripts/gaps.ts`](../research/scripts/gaps.ts) |
| [`track-record.svg`](../research/charts/track-record.svg) | [`research/scripts/track-record.ts`](../research/scripts/track-record.ts) |
