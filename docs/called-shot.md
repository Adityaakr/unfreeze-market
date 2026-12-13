# Called shot

Before the lending oracles reopen after a weekend freeze, Unfreeze freezes the price each oracle
is about to print (the shadow price at a cut-off) and the loans that price will hurt, hashes the
file and stamps the hash on Solana. After the reopen the forecast is checked against the first
print. The page is `/app/called-shot`; when markets are open `/app` opens on it (the recorded
reopen, with a scrubber and a countdown to the next freeze), and while the oracles are frozen
`/app` opens the live Desk.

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

## How it runs

1. **Cut-off (automatic).** The recorder (`apps/recorder/src/forecast.ts`, `maybeForecast`) checks
   every 20 s. Once the cut-off minute's tick has finished (or 3 minutes after the cut-off at most)
   it reads, as of that minute, every asset's quotes, the recorder-v1 shadow, every lending oracle
   with the mint multiplier in force, and the latest loan snapshot of each protocol, builds the file
   with `buildForecast` (`@unfreeze/engine`), serialises it with `canonicalJson` (keys sorted, no
   whitespace) and stores the exact bytes and their SHA-256 in the `forecasts` table
   (`apps/recorder/migrations/002_forecasts.sql`). One row per cut-off, never rewritten.
2. **Publish before the reopen (owner).** Open `/app/called-shot`: it shows the hash, the post text
   (per-stock call and hash, no wallets; "Copy post") and the **Stamp forecast** button. The button
   builds one SPL Memo instruction carrying the hash, and the owner's own wallet signs and sends it
   on mainnet. The server never signs and nothing is sent until the button is pressed. Then add the
   memo signature and the X post URL to `apps/web/src/data/called-shot.json` under the cut-off key;
   the page then checks on chain that the memo log carries the hash and shows "Hash verified on
   chain".
3. **Reveal (automatic, T1 + 30 min).** `/api/forecast` starts returning the per-loan table and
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

| Route                             | Returns                                                                                                                               |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/forecast?cutoff=`           | latest (or given) forecast: hash, times, `revealed`, the file without `loans` until revealed                                          |
| `/api/forecast/raw?cutoff=`       | the exact hashed bytes, after the reveal (403 before); header `x-sha256`                                                              |
| `/api/forecast/reconcile?cutoff=` | first prints, per-row errors, summary; per-loan outcome after the reveal                                                              |
| `/api/forecast/preview?at=`       | rehearsal: the file as it would be built at `at` (public part and hash). At the official cut-off minute it reproduces the stored hash |
| `/api/forecasts`                  | every stored cut-off with its hash                                                                                                    |

Verify a hash: `curl -s "$RECORDER/api/forecast/raw?cutoff=2026-12-14T00:15:00.000Z" | shasum -a 256`.

## Post text

The page builds it (`postText` in `apps/web/src/lib/calledshot/text.ts`): stocks with a Jupiter Lend
vault first (they print at T1), then the rest, up to six, then the hash and the page link. The
per-loan table is never in the post.

## What it does not claim

- The forecast is Unfreeze's shadow price, built from CoinGecko data; it is not a CoinGecko field.
- Kamino held its price to the Monday open in every replay (docs/research.md), so its rows are
  scored at T2, not at the reopen.
- Measures risk; not financial advice.
