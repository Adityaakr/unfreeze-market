# Lender screen

`/app/lender` restates a whole lending market at the shadow price and ranks what could go wrong at
the unfreeze. Server code: `apps/web/src/lib/lender/` (`core.ts` is pure, `server.ts` is
`server-only`); UI: `apps/web/src/components/lender/`; routes: `apps/web/src/app/api/lender/`.

## Markets

The picker lists every market with a stock-backed loan in the recorder's latest loan snapshot:
Kamino xStocks (`5wJeMr…`), Kamino Opening Bell (`CF32kn…`), Jupiter Lend stock vaults (all
`NVDAx`, `TSLAx`, `SPYx`, `QQQx` vaults), Kamino Sentora xStocks (`8BNUWR…`), Kamino STRCx
(`B7a2Dm…`) and all of them together. `?market=` takes the key (`kamino-xstocks`,
`kamino-opening-bell`, `jupiter`, `kamino-sentora`, `kamino-strcx`, `all`).

## Data flow

| Input                         | Source                                                                                                                                                                                                     |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every open loan               | Recorder `/api/loans` (Kamino obligations every 10 min, Jupiter Lend positions every 30 min; docs/recorder.md). A loan counts when it has debt and a tokenized-stock collateral leg.                       |
| Shadow price, band low, grade | The Desk's live rows (`loadDesk("live")`, docs/desk.md)                                                                                                                                                    |
| Oracle per share              | The Desk row's `markets[]` entry for the loan's own market (invariant 4: a shadow price is compared only with its own market's oracle)                                                                     |
| Depth within 2%               | Recorder `/api/assets` pool reserves (CoinGecko onchain pools): `depth2% = 0.5% × Σ reserve`, the constant-product bound. Concentrated pools are deeper near the price, so this overstates the concession. |

Each loan is restated in "oracle dollars": a leg of value V (the protocol's own value at its
oracle) becomes amount V at price 1, and a stock leg is scaled by `S / O` (shadow) or
`band low / O` (conservative). Kamino exposes only the obligation's limits, so every leg takes the
obligation's average threshold `θ = liquidation_borrow / deposited` and
`maxLtv = allowed_borrow / deposited`: exact for single-stock loans, an average for mixed ones.
Health now therefore equals Kamino's own `liquidation_borrow / bf_adjusted_debt`.

## Measures (all from `@unfreeze/engine`, `packages/engine/src/lender.ts`)

| Measure                      | Definition                                                                                                                                                                         | Engine                |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| Total debt                   | Σ debt legs at the protocol's prices                                                                                                                                               | `sum`                 |
| Debt at risk                 | Debt of loans with H < 1 at the band low                                                                                                                                           | `debtAtRisk`          |
| Watch list                   | Loans with 1 ≤ H at shadow < 1.15                                                                                                                                                  | `watchList`           |
| Shortfall by scenario        | Every stock at `O × (1 + g)`, g = −5%, −10%, −20%; liquidatable loans sell all stock collateral; concession `min(50%, 1% × sold / depth2%)`; shortfall = Σ max(0, debt − proceeds) | `scenarioShortfall`   |
| Depth cover                  | Collateral to sell / depth within 2% (per stock and in total)                                                                                                                      | `scenarioShortfall`   |
| Concentration                | Debt share of the five largest borrowers (wallet; Jupiter: position)                                                                                                               | `concentration`       |
| Stale-price borrowing, drawn | Per loan: debt ≤ capacity at O and debt > capacity at S; excess = debt − capacity at S (capacity = Σ value × maxLtv)                                                               | `stalePriceBorrowing` |
| Stale-price borrowing, open  | Σ max(0, capacity at O − max(debt, capacity at S))                                                                                                                                 | `borrowCapacity`      |
| Suggested temporary limits   | Haircut `1 − band low / O` for stocks whose band low is more than 1% under O; a borrow pause when capacity exists only at the frozen price                                         | —                     |

Grade C shadows and loans whose stock has no shadow in its market are kept in the table (grey) but
left out of debt at risk, the watch list and stale-price borrowing (invariant 7).

The recorder API serves only the latest loan snapshot, so live stale-price borrowing measures each
loan's standing now, not each borrow's minute. The Replay screen checks freeze-time draws hour by
hour for the November weekends.

## Outputs

- Ranked table (lowest health at shadow first, 250 rows on screen) with drawers for health and
  distance to liquidation. **Open** goes through `GET /api/lender/open`: Kamino loans carry their
  owner; a Jupiter Lend loan (`jup:<vault>:<position>`) is a position NFT, whose mint is the PDA
  `["position_mint", vault u16 LE, position u32 LE]` of the vaults program
  `jupr81YtYssSyPt8jbnGuiWon5f6x9TcDEFxYe3Bdzi`; its holder is read with one `getProgramAccounts`
  and the browser lands on `/app/position?wallet=<holder>`.
- Weekend report: `GET /api/lender/report?market=&format=json|csv` (every ranked loan; CSV with the
  summary as `#` comment lines), the printable page `/app/lender/report?market=` (print hides the
  app shell), and `POST /api/lender/webhook {url, market}` which posts the report JSON (without the
  full positions list) once to a public `https` endpoint. The webhook refuses non-https URLs,
  credentials in the URL, localhost, `.local`/`.internal` names and any host resolving to a private,
  loopback, link-local or multicast address, does not follow redirects and times out after 8 s.
  Nothing is stored.

## Demo mode

`src/data/demo/lender.json`: each market's derived numbers and its 250 lowest-health loans,
recorded from the live route on Sun 13 Dec 2026 mid-freeze. In demo mode the CSV lists those 250.
Re-record with the app running in live mode:

```sh
node apps/web/scripts/demo-lender.mjs http://localhost:3000   # also writes replay-live.json
```

## Tests

`apps/web/e2e/lender.spec.ts` (desktop and phone): KPIs, scenarios, stocks, stale borrowing,
limits, ranked rows, drawers, market switch, open-in-Position redirect, CSV/JSON/printable totals,
webhook refusals, and a live read that checks no CoinGecko key leaks.
