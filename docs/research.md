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

## Charts

| Chart | Made by |
|---|---|
| [`gaps-histograms.svg`](../research/charts/gaps-histograms.svg) | [`research/scripts/gaps.ts`](../research/scripts/gaps.ts) |
