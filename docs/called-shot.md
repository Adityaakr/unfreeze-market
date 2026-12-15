# Called shot

Before the lending oracles reopen after a weekend freeze, Unfreeze freezes the price each oracle
is about to print (the shadow price at a cut-off) and the loans that price will hurt, hashes the
file and stamps the hash on Solana. After the reopen the forecast is checked against the first
print. The page is `/app/called-shot`; when markets are open `/app` opens on it (the recorded
reopen, with a scrubber and a countdown to the next freeze), and while the oracles are frozen
`/app` opens the live Desk.

This page is the live half of the evidence. Every past weekend, rebuilt and scored, is in
[track-record.md](track-record.md).

## Timeline (weekend of 11-14 Dec 2026)

| Event                               | ET               | UTC              | IST       |
| ----------------------------------- | ---------------- | ---------------- | --------- |
| Freeze starts                       | Fri 11 Dec 20:00 | Sat 01:00        | Sat 06:30 |
| **Cut-off: forecast frozen**        | Sun 13 Dec 19:15 | Mon 14 Dec 00:15 | Mon 05:45 |
| **T1: Jupiter Lend's feed reopens** | Sun 20:00        | Mon 01:00        | Mon 06:30 |
| Exchanges reopen (23/5)             | Sun 21:00        | Mon 02:00        | Mon 07:30 |
| Per-loan table revealed             | Sun 21:30        | Mon 02:30        | Mon 08:00 |
| T2: regular open (Kamino prints)    | Mon 09:30        | Mon 14:30        | Mon 20:00 |

The cut-off is 19:15 ET on the day before the reopening trading day (`forecastCutoff` in
`packages/engine/src/forecast.ts`), 45 minutes before the feed's reopen. The reveal is 21:30 ET the
same day (`forecastRevealAt`), 30 minutes after the later of the two possible reopens.

## When the oracles reopened last weekend (Sun 6 Dec, the first 23/5 Sunday)

Read from chain and Kamino's price history on 13 Dec:

- **Jupiter Lend (Chainlink Data Streams report, NVDAx).** The report account Jupiter's oracle program
  refreshes (`A4RuZpjfbdzo1fQTqu1ng7kNya1knC2fHSSG5Sv4G4EH`, `RefreshPriceFeedWithChainlink`)
  showed market status 5 with the last price held at 133.01 all weekend. At **20:00:58 ET** it
  flipped to status 4 and printed 137.07 (tx `3jy4eRzY27cjPLJbEK2wHuvaT3MUswkrisoub6tKWesSZT21cdp4rMkQJv3RSysFb545fFXKb8Mgfc5iZbiUPtWD`), then 137.03, 135.53,
  136.58 over the next minutes: one step, then a live feed. Exchanges reopen at 21:00 ET under
  23/5, but the feed resumed at 20:00 ET, so T1 stays 20:00 ET.
- **Kamino (NVDAx, TSLAx, QQQx, SPYx).** One price from Friday's close until **Mon 7 Dec 09:30:10 ET**,
  then a step (NVDAx 139.13 to 130.38, TSLAx 410.54 to 373.32) and a glide over the following
  minutes (NVDAx 129.27, 128.17, 128.84). Kamino prints at T2, as in the November replays.

## This weekend's call (locked Mon 14 Dec 00:15 UTC, 05:45 IST)

The recorder stored the forecast at 00:15:07 UTC (`createdAt` in `/api/forecast`): sha256
`c6b92aac94edfa3b7a8232fabb50ef54040e84a5404954925f8fae1def9cb5bb`.
`/api/forecast/preview?at=2026-12-14T00:15:00Z` rebuilds the same hash from the recorder's data for
that minute. Public part:
[`research/out/forecast-2026-12-14.public.json`](../research/out/forecast-2026-12-14.public.json).
3,095 stock-backed loans read ($15.8M of debt): 0 below health 1 at the call, 4 on the watch list
($2,102 of debt); the per-loan table is sealed in the hash until 02:30 UTC.

| Stock | Prints first     | Frozen oracle | Our call | Grade | Step   |
| ----- | ---------------- | ------------- | -------- | ----- | ------ |
| NVDA  | Jupiter Lend, T1 | 128.14        | 128.27   | A     | 0.10%  |
| TSLA  | Jupiter Lend, T1 | 351.30        | 351.98   | A     | 0.19%  |
| SPY   | Jupiter Lend, T1 | 708.09        | 709.47   | A     | 0.20%  |
| QQQ   | Jupiter Lend, T1 | 642.28        | 643.54   | A     | 0.20%  |
| AAPL  | Kamino, T2       | 338.66        | 339.74   | A     | 0.32%  |
| GOOGL | Kamino, T2       | 268.83        | 270.85   | A     | 0.75%  |
| META  | Kamino, T2       | 687.34        | 690.92   | A     | 0.52%  |
| HOOD  | Kamino, T2       | 67.14         | 68.25    | A     | 1.65%  |
| CRCL  | Kamino, T2       | 44.10         | 45.36    | A     | 2.86%  |
| MSTR  | Kamino, T2       | 60.19         | 62.09    | A     | 3.16%  |
| FWDI  | Kamino, T2       | 2.64          | 2.73     | A     | 3.41%  |
| GLXY  | Kamino, T2       | 9.32          | 9.26     | B     | -0.70% |
| STRC  | Kamino, T2       | 92.00         | 92.60    | A     | 0.65%  |

The post:

```text
Called shot: what Solana's lending oracles print when they reopen, Sun 20:00 ET (06:30 IST).
NVDA $128.27 (+0.10% vs frozen)
TSLA $351.98 (+0.19% vs frozen)
SPY $709.47 (+0.20% vs frozen)
QQQ $643.54 (+0.20% vs frozen)
AAPL $339.74
GOOGL $270.85
Loans it hurts: sealed in the hash, out Sun 21:30 ET.
sha256 c6b92aac94edfa3b7a8232fabb50ef54040e84a5404954925f8fae1def9cb5bb
unfreeze-market.vercel.app/app/called-shot
```

## The result (Mon 14 Dec)

At 02:30 UTC the recorder released the file; its bytes hash to the locked sha256
(`node research/scripts/forecast.ts verify`), saved as
[`research/out/forecast-2026-12-14.json`](../research/out/forecast-2026-12-14.json). The
reconciliation is [`research/out/called-shot-2026-12-14.json`](../research/out/called-shot-2026-12-14.json)
(`node research/scripts/forecast.ts reconcile`).

The hash was also submitted to OpenTimestamps at 00:15:46 UTC and is committed in Bitcoin block
980059 (mined 00:22:13 UTC, before T1): proof
[`research/out/forecast-2026-12-14.json.ots`](../research/out/forecast-2026-12-14.json.ots), block
and merkle root in [`forecast-2026-12-14.ots.json`](../research/out/forecast-2026-12-14.ots.json).
No Solana memo was sent this weekend. Every claim with a check command:
[`research/out/evidence-2026-12-14.json`](../research/out/evidence-2026-12-14.json).

Jupiter Lend's feed came back later than last week: the first changed prices are in the recorder's
01:10 to 01:13 UTC minutes (06:40 to 06:43 IST, about 20:10 ET), against 20:00:58 ET on 6 Dec.

| Stock | Frozen | Our call | First print (UTC) | Our miss | Frozen miss |
| ----- | ------ | -------- | ----------------- | -------- | ----------- |
| NVDA  | 128.14 | 128.27   | 129.01 (01:11)    | 0.57%    | 0.67%       |
| TSLA  | 351.30 | 351.98   | 353.61 (01:12)    | 0.46%    | 0.65%       |
| SPY   | 708.09 | 709.47   | 710.49 (01:13)    | 0.14%    | 0.34%       |
| QQQ   | 642.28 | 643.54   | 645.27 (01:10)    | 0.27%    | 0.46%       |

The call was closer than the frozen price on 4 of 4 Jupiter Lend markets: median miss 0.36%
against 0.56%. None of the four prints fell inside the 10 to 90 band; every stock rose further than
the call.

At T2 Kamino printed (most stocks 14:27 to 14:33 UTC; AAPL at 13:08, FWDI at 10:39 and GLXY at
09:00). There the call lost: closer than the frozen price on 4 of 13 stocks (TSLA, GOOGL, FWDI,
STRC), median miss 0.54% against 0.32%, counting NVDA, SPY and QQQ once although two Kamino markets
list them. Most stocks were back near Friday's close by the Monday print. Over all 20 market rows
the recorder's summary is 8 of 20 closer, median miss 0.50% against 0.33%. The four watch-list loans
(all Kamino xStocks, $2,102 of debt, health 1.03 to 1.15 at the call) stayed above health 1 at the
print, the lowest at 1.009. Per-row figures: [`research/out/called-shot-2026-12-14.json`](../research/out/called-shot-2026-12-14.json)
(`node research/scripts/forecast.ts reconcile 2026-12-14T00:15:00Z`, rerun after T2) and the README.

## Two calls a weekend (from 18-21 Dec 2026)

The 14 Dec result showed two faults in how Kamino was called, not only in the price:

- **The call was 14 hours old.** It locked Sunday 19:15 ET; Kamino holds its price to the regular
  open. The calibration puts the median error at 0.76% with 8 to 16 hours to go and 0.38% in the
  last hour ([research.md](research.md)).
- **Drift was read as the reopen.** "First price that differs" scored NVDA and AAPL on moves of
  0.01%, minutes to hours before the open. [track-record.md](track-record.md) had already dropped
  that rule for the history.

| Call       | Locks                           | Covers                           | Judge                                                                    |
| ---------- | ------------------------------- | -------------------------------- | ------------------------------------------------------------------------ |
| Sunday     | 19:15 ET, the day before reopen | every oracle; Jupiter Lend at T1 | first price that differs from the frozen one (unchanged)                 |
| **Kamino** | 09:00 ET, the reopening day     | Kamino oracles and loans only    | the oracle's price at **10:00 ET**, moved or not, at most 10 minutes old |

The Kamino call's baseline is the price the oracle held at the lock. Each stock counts once, on the
Kamino xStocks market where it is listed there. These rules are written into the file
(`method.scoring`), so the hash seals them with the prices; the loans open at 10:05 ET. First one:
Mon 21 Dec 2026, 09:00 ET (14:00 UTC). The Sunday call still scores its Kamino rows as before, and
the 14 Dec result stands as published.

**Rehearsal, not a result.** The same code run afterwards on the recorder's 14 Dec minutes
(`/api/forecast/preview?at=2026-12-14T14:00:00Z` against `/api/oracle` at 15:00 UTC) is closer on 11 of
13 stocks, median miss 0.38% against 0.99%. The rule was chosen after seeing that weekend and
nothing was sealed, so it counts for nothing in the record. The history is the
better guide to what to expect: taken at 09:00 ET and rebuilt with perps, our price was closer to
Kamino's first print on 71% of 588 stock-weekends, and on 82% of the 288 where it had moved 1% or more
([track-record.md](track-record.md)). Kamino's hourly history cannot test the 10:00 ET rule itself
([results-protocol.md](results-protocol.md#changes-after-the-run)), so the first real test of it is
21 Dec.

Code: `forecastCutoffT2` and `scoringPrint` (`packages/engine/src/forecast.ts`), `dueForecast`
(`apps/recorder/src/forecast.ts`), the page's section
(`apps/web/src/components/calledshot/kamino-call.tsx`).

## How it runs

1. **Cut-off (automatic).** The recorder (`apps/recorder/src/forecast.ts`, `maybeForecast`) checks
   every 20 s. Once the cut-off minute's tick has finished (or 3 minutes after the cut-off at most)
   it reads, as of that minute, every asset's quotes, the recorder-v1 shadow, every lending oracle
   with the mint multiplier in force, and the latest loan snapshot of each protocol, builds the file
   with `buildForecast` (`@unfreeze/engine`), serialises it with `canonicalJson` (keys sorted, no
   whitespace) and stores the exact bytes and their SHA-256 in the `forecasts` table
   (`apps/recorder/migrations/002_forecasts.sql`). One row per cut-off, never rewritten.
2. **Publish before the reopen (owner).** Open `/app/called-shot`: once locked, the proof row
   under "The call" shows the hash (copy), **Stamp forecast** and **Copy post** (a drawer with the
   post as it reads, a copy button and "Open in X"). Stamp builds one SPL Memo instruction carrying
   the hash, and the owner's own wallet signs and sends it on mainnet. The server never signs and nothing is sent until the button is pressed. Then add the
   memo signature and the X post URL to `apps/web/src/data/called-shot.json` under the cut-off key;
   the page then checks on chain that the memo log carries the hash and shows "Hash verified on
   chain".
3. **Reveal (automatic, 21:30 ET).** `/api/forecast` starts returning the per-loan table and
   `/api/forecast/raw` the exact hashed bytes.
4. **Reconcile (automatic, live).** `/api/forecast/reconcile` finds each oracle's first print after
   the cut-off (first recorder minute whose per-share price differs from the frozen price) and
   scores the call against it; the page reads it on every load. Kamino's rows fill in at T2.
5. **Commit the record.** `node research/scripts/forecast.ts verify` writes
   `research/out/forecast-<date>.json` (byte-identical to the hashed file, checked) and
   `node research/scripts/forecast.ts reconcile` writes `research/out/called-shot-<date>.json`.

## The file

`kind: "unfreeze-forecast"`, `version: 1`. Fields: `window` (freeze start, T1, T2), `cutoff`,
`method` (formulas in words), `stocks` (per asset: `forecast` = shadow price, band, grade, sources,
method, the five heaviest quotes; `oracles` = each lending market's frozen price per share, raw
price, multiplier, when it prints (Jupiter T1, Kamino T2) and the expected step; `noCall` for grade
C or a forecast more than 25% from every oracle, i.e. a unit mismatch), `loans` (loans healthy at
the frozen price that fall below health 1.15 at the forecast and below their current health, debt
at least $10, each priced at its own market's oracle, with legs), `loanSummary`, `source`,
attribution and disclaimer.

Health at the forecast: `H_f = H_now × (Σ collateral legs × forecast/frozen ÷ collateral) ÷
(Σ debt legs × forecast/frozen ÷ debt)`, with `H_now` = liquidation borrow limit / borrow-factor
adjusted debt as each protocol reports it.

## API (recorder, read-only)

| Route                                | Returns                                                                                                                               |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/forecast?cutoff=`              | latest (or given) forecast: hash, times, `revealed`, the file without `loans` until revealed                                          |
| `/api/forecast/raw?cutoff=`          | the exact hashed bytes, after the reveal (403 before); header `x-sha256`                                                              |
| `/api/forecast/reconcile?cutoff=`    | first prints, per-row errors, summary; per-loan outcome after the reveal                                                              |
| `/api/forecast/preview?at=`          | rehearsal: the file as it would be built at `at` (public part and hash). At the official cut-off minute it reproduces the stored hash |
| `?checkpoint=T2` on the routes above | the Kamino call instead of the Sunday call (`forecast`, `reconcile`, `preview`; a `cutoff` picks either)                              |
| `/api/forecasts`                     | every stored cut-off with its hash                                                                                                    |

Verify a hash: `curl -s "$RECORDER/api/forecast/raw?cutoff=2026-12-14T00:15:00.000Z" | shasum -a 256`.

## Post text

The page builds it (`postText` in `apps/web/src/lib/calledshot/text.ts`): the oracle reopen time
(Jupiter Lend's feed, Sun 20:00 ET, not the exchanges' 21:00), stocks with a Jupiter Lend vault
first (they print at T1), then the rest, up to six, then when the loans come out, the hash and the
page link. The per-loan table is never in the post.

## The page

- **Hero:** one status line that moves through the weekend ("Forecast locks in 3h 12m", "Reopen
  in 41m" with "Locked · sha256 …", "Reopened · waiting for the first print", "Result · our call
  missed by …"), and four beats with IST and ET times: forecast locks, Jupiter Lend reopens, loans
  revealed, Kamino reopens. The page refreshes itself when a beat passes
  (`apps/web/src/components/calledshot/status.tsx`).
- **The call:** the proof row (once locked) and one row per stock: frozen oracle (the market that
  prints first), our call, the change. After the first prints the row shows the print and the
  miss, ours and the frozen price's.
- **The chart:** frozen oracle against our price over the freeze so far (the recorder's minutes);
  after the reopen it narrows to cut-off − 3 h to T1 + 2 h, and Play runs from the cut-off,
  slows for the last minutes before the first print, and holds 900 ms when the oracle snaps.
- **Loans it flags:** counts and "sealed in the hash" until the reveal, then the table.
- Last weekend's call stays the page through the week; at the next freeze it turns to the coming
  call (`loadCalledShot`).

## What it does not claim

- The forecast is Unfreeze's shadow price, built from CoinGecko data; it is not a CoinGecko field.
- Kamino held its price to the Monday open in every replay (docs/research.md), so its rows are
  scored at T2, not at the reopen.
- Measures risk; not financial advice.
