# Results protocol: the backtest with perps

Written 16 Dec 2026, before any score that uses perp or futures history was computed, and pushed to
GitHub before the run. The script is `research/scripts/perp-record.ts`; whatever it prints is what
gets published, including the parts that miss.

**Known when this was written.** The token-only history ([track-record.md](track-record.md)): 54%
closer than the Friday close at the Sunday cut-off, 68% before the open, with smaller mean errors and
a better CRPS. The 14 Dec weekend: Jupiter Lend 4 of 4, Kamino 4 of 13. Which venues have candles and
from when. **Not known:** any accuracy figure from perps, futures or a blend of them.

## Why run it again

The published history scores Solana pool prices only, because CoinGecko keeps no perp history. The
live price is more than 90% perps by weight. The exchanges themselves serve hourly candles, so the
price the product publishes can be rebuilt for past weekends.

## Data

| Source                                         | From                                                              | Used as       |
| ---------------------------------------------- | ----------------------------------------------------------------- | ------------- |
| Solana pools, CoinGecko onchain candles        | Jul 2025                                                          | as before     |
| Bitget USDT stock perps, 1h                    | 19-27 Aug 2025; QQQ 28 Oct 2025; SPY 11 Feb 2026                  | perp venue    |
| Hyperliquid `xyz` perps, 1h (4h before 21 May) | Nov-Dec 2025, per stock; no SPY or QQQ contract on the same share | perp venue    |
| Binance USDT stock perps, 1h                   | Jan-Apr 2026, per stock                                           | perp venue    |
| Bybit USDT stock perps, 1h                     | Apr-May 2026, per stock                                           | perp venue    |
| Nasdaq-100 futures (`NQ=F`, Yahoo), 1h         | whole window                                                      | model M4 only |

Blue Ocean and other overnight venues publish no free history, so they are not used.

## Rows, judge and horizons (unchanged)

Rows, frozen price, first print and skips are those of `track-record.ts`: Kamino's xStocks market,
ten stocks, every weekend since July 2025, up to the weekend that reopened on 7 Dec 2026. The 14 Dec
weekend is the live, held-out result and is not added to the history. Two horizons: the cut-off
(Sunday 19:00 ET candle) and before the open (Monday 09:00 ET candle, when the Kamino call locks).

A second judge is reported beside the first: the oracle's price at 10:00 ET, moved or not. That is
the rule sealed into the Monday call.

## Models

- **M0, Friday close.** The frozen price.
- **M1, tokens only.** The published history.
- **M2, venue median (primary).** The live price's method. Each source is a ratio to its own price at
  the Friday close; the forecast is the weighted median. Pools weigh their reserve up to $2M, as now.
  Perps weigh up to $20M; open interest has no history, so the weight is the venue's median daily
  volume over the seven days before the close. A candle with no volume, or more than 3 hours old at
  the horizon, is dropped. Nothing is fitted.
- **M3, M2 shrunk toward Friday.** `ln f = b x ln(M2)`, one `b` for quiet signals (under 0.25 of the
  stock's weekend sigma) and one for the rest, fitted by least absolute error on earlier weekends.
- **M4, M2 plus Nasdaq futures.** `ln f = a x ln(M2) + c x beta x futures move`, fitted the same way;
  `beta` from the stock's earlier weekend gaps against QQQ's.

Fits use only weekends that closed before the one scored, and need 100 earlier rows; until then M3
and M4 equal M2. They minimise error, never the share of wins: shrinking hard toward the Friday close
raises the share of wins without making the price better, so that share is not a fitting target.

## What is reported

1. **Primary:** M2 on rows with at least one perp venue, at both horizons. Share closer than the
   Friday close, median and mean absolute error, 95% band coverage, CRPS.
2. The same for every model, and for all rows with or without perps.
3. **The bar stays:** 80% of stock-weekends closer, and 90 to 97% of prints in the 95% band.
4. **When it speaks** (known in advance): rows where the forecast itself differs from the frozen price
   by at least 1%. Also at 0.5%, 2% and 3%, so the choice of 1% can be checked.
5. **Weekends that moved** (known only afterwards, and labelled so): rows where the print moved by at
   least 1%, with the same other thresholds.
6. **Dollars:** each reserve's deposits at Saturday noon times the error of each price.
7. **Warning time:** the alarm is the first of two hours in a row, after Friday 20:00 ET, with M2 at
   least 1% from the frozen price. Right when the print moved at least 1% the same way. Reported:
   share of alarms that were right, share of 1% moves that had an alarm, median hours of warning.
8. Intervals are 95% weekend-block bootstraps (10,000 draws, fixed seed), because stocks move together
   within a weekend.

**Example weekends** are picked after the fact and labelled as examples: weekends with at least eight
stocks scored, ranked by the share closer before the open, then by the size of the move. The three
best are shown with the count of weekends won and lost, and the three worst.

Any change to these rules after the run is listed below with its reason.

## Changes after the run

Every figure the rules above ask for is unchanged since the first run. Four things differ from the
text or were added:

1. **Warning time is counted from the second of the two hours**, not the first, because nobody can
   act on an alarm before it is confirmed. This shortens every warning by an hour. It was coded this
   way before the first run.
2. **The 10:00 ET judge cannot be read from this history.** Kamino's hourly value is not taken at a
   fixed minute: on 14 and 15 Dec most values match the recorder's :45 reading
   (`node research/scripts/kamino-sample-minute.ts`), and earlier months fit other minutes. On 172
   of the 364 stock-weekends where the print moved 1% or more, the value labelled 09:00 ET was still
   the frozen price. The result is published anyway, and it is bad: 41.6% closer before the open,
   33.1% at the Sunday lock. Live Kamino calls are scored from minute readings instead.
3. **A third judge was added after seeing the second fail:** the stock's official opening price,
   which does not depend on when Kamino samples. `track-record.ts` already reported it for the
   token-only history. Read it as a check on the primary result, not as a pre-registered one.
4. **One loan was traced hour by hour**, the NVDAx loan liquidated on 9 Nov 2026 that
   [research.md](research.md) already described. It is one example, picked because it was liquidated.
