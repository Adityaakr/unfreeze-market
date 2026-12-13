# Replay screen

`/app/replay` puts a past weekend on a timeline: the price the market held against the shadow
price, each loan's health at both, and what the unfreeze did. Server code:
`apps/web/src/lib/replay/`; UI: `apps/web/src/components/replay/`; routes:
`apps/web/src/app/api/replay/`.

## Weekends

| Tab                | Data                                                                                                                  | Made by                                                          |
| ------------------ | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Nov 7-8 (first)    | `apps/web/src/data/replay/2026-11-07-drop.json`                                                                       | `research/scripts/replay.ts`, `research/scripts/kamino-loans.ts` |
| Nov 14-15          | `apps/web/src/data/replay/2026-11-14-rally.json`                                                                      | same                                                             |
| Nov 23             | `apps/web/src/data/replay/2026-11-23-preopen.json`                                                                    | same                                                             |
| This weekend, live | Recorder `/api/shadow?asset=&from=<freeze start>` (5-minute buckets of the minute series) and the Lender's live loans | `apps/recorder`, `apps/web/src/lib/replay/server.ts`             |

`apps/web/scripts/replay-data.mjs` slims `research/out/replay-<id>.json` into the files above
(derived numbers only): the 5-minute timeline `[t, shadow, band low, band high, sources, oracle]`,
the freeze per Kamino market (price held, hours, first new price, step), session lows, when the
token market priced 25-100% of the Monday move, the five-minute move (Nov 23), and the loans. Rerun
it after `research/scripts/replay.ts`:

```sh
node apps/web/scripts/replay-data.mjs
```

## What the screen shows

- **Chart**: oracle (stepped, Kamino xStocks) against shadow and its band, with Friday close,
  freeze, T1 and T2 marked and Friday close / Monday open as levels. Drag or tap to move the cursor.
- **Stepper**: previous / play / next hour and a slider; the readout gives oracle, shadow, gap and
  live sources at that hour.
- **Loans at both prices**: past weekends use the hourly health rows of `kamino-nvdax-loans.json`
  (the eight nearest at the shadow price, then the largest, 14 in all, with the sample sizes
  `loansWithHourlyRows` and `loansWithDebt`). The live run restates today's loans holding the stock
  at the stepper's hour: `H at shadow = H now × (1 + share × (S / O − 1))`, share being the loan's
  collateral value in that stock.
- **What happened at the unfreeze**: per Kamino market the step at the first new price; loans below
  health 1 at T1 and before the open at each price; if none, the screen says so and names how close
  the nearest came (spec reporting rule); liquidations in the window with their transactions.
- **Borrowing during the freeze**: the freeze action summary and the ten largest draws, each placed
  against the loan's health in that hour. A draw is flagged "stale only" when health at the oracle
  is at or above the borrow floor (liquidation LTV / max LTV: xStocks 0.65 / 0.55, Sentora
  0.73 / 0.62) and health at shadow is below it. None of the November draws was stale-only.
- **Live checkpoints**: for T1 and T2, the oracle before, its first new price within four hours,
  the step, and the shadow's error against that price. Pending until the checkpoint passes.
- Every chart links to its script, dataset and committed SVG on GitHub; every statistic shows its
  sample size; missing values render as a dash.

## Demo mode

Past weekends are the same in both modes. The live tab in demo mode reads
`src/data/demo/replay-live.json` (NVDA, TSLA, SPY, MSTR, CRCL), recorded with
`node apps/web/scripts/demo-lender.mjs`.

## Tests

`apps/web/e2e/replay.spec.ts`: Nov 7-8 by default, chart, stepper, loans, unfreeze, script links,
the other two weekends, the live tab in demo, the API index, and a live recorder read.
