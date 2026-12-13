# @unfreeze/engine

Pure functions, no I/O. Money is `decimal.js` (`D`, 40 significant digits, half-even); inputs accept
strings so no float enters a dollar amount. Probabilities, z-scores and volatilities are dimensionless
and use plain numbers. Import from `@unfreeze/engine` (TypeScript source export, like
`@unfreeze/coingecko`; Next.js needs `transpilePackages: ["@unfreeze/engine"]`).

The spec's formulas did not export from the build doc. Each formula below is derived from the spec's
definitions; the decision it rests on is noted where the spec leaves room.

## Units (`units.ts`)

| Function                          | Formula                                                                                                          |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `effectiveMultiplier(cfg, now)`   | `newMultiplier` if `now >= newMultiplierEffectiveTimestamp > 0`, else `multiplier` (Token-2022 Scaled UI Amount) |
| `hasPendingMultiplierChange`      | a different multiplier takes effect after `now` (flag it on screen)                                              |
| `rawToUiAmount(raw, decimals, m)` | `raw / 10^decimals × m`                                                                                          |
| `uiToRawAmount(ui, decimals, m)`  | `floor(ui / m × 10^decimals)`                                                                                    |
| `toPerShare(price, basis, m)`     | `price / m` for `raw`; unchanged for `share` and `ui`                                                            |

CoinGecko onchain prices for the wrappers already track the per-share price (see
`docs/data-checks.md`), so they enter with basis `share`. Only prices read from raw token units
(pool reserves, an oracle that prices raw tokens) are divided.

## Shadow price (`shadow.ts`)

Weights per quote `q`:

| Source                | Weight `w`                                                                       |
| --------------------- | -------------------------------------------------------------------------------- |
| Solana pool           | `min(reserve_usd, 2,000,000)`                                                    |
| RWA ticker off Solana | 2% depth, `(cost_to_move_up_usd + cost_to_move_down_usd) / 2` (`tickerDepthUsd`) |
| Equity perp           | `min(open_interest_usd, 20,000,000)`; null OI = no weight                        |
| Treasury model        | `250,000 − Σ w_market`, only when `Σ w_market < 250,000`                         |

Filters (`dropReason`): bad price (≤ 0), anomalous flag, stale flag or no trade for 10 min (perp) /
30 min (pool, ticker), pool reserve under $25k, zero weight. Tickers whose base is one of the stock's
Solana mints are left out by the caller (`isOffSolanaTicker`): those markets are read as pools.

Weighted percentile (`weightedPercentile`): sort by per-share price `p_i = toPerShare(q_i)`, accumulate
weight; return the first `p_i` with `Σ_{j≤i} w_j > P × W`; when it equals `P × W` exactly, average `p_i`
and `p_{i+1}`. This is the standard weighted median at `P = 0.5`, so one thin source cannot move it.

- Shadow `S = wpct(0.5)`, band `[wpct(0.1), wpct(0.9)]`, band width `b = (hi − lo) / S`.
- Grade: **A** if ≥ 3 sources, one is a perp, and `b < 1%`; **B** if ≥ 2 sources and `b ≤ 3%`; else **C**.
  A treasury-model price is capped at B. (The spec's "B for two sources or a band of 1-3%" is read as
  "two or more sources and a band of at most 3%"; one source is always C.)
- Gap vs oracle `g = S / O − 1`, both per share (`gapVsOracle`).
- Sanity guard `guardGrade(grade, g, n)`: |g| > 25% with fewer than 5 sources is more likely a bad
  feed than a real move, so the grade drops to C (no advice on its own).

Treasury company (`treasuryShadowValue`): with `a_i` coins per share (`amount_per_share`), `C_i` the
coin price, `O` the frozen share price,

    S = O × Σ a_i C_i,now / Σ a_i C_i,freeze

It assumes the premium to NAV holds and ignores debt. `treasurySensitivity` shows
`S_β = O × (1 + β r)` for β ∈ {0.5, 1, 1.5, 2}, `r` the move in coin value per share; `treasuryNav` gives
`NAV/share = Σ a_i C_i` and `mNAV = price / NAV`.

Recorded check (fixture `test/fixtures/nvda-2026-12-12.json`, Sat 12 Dec 20:50 UTC, mid-freeze):
S = 127.970, band 127.940-128.230 (0.23%), grade A, 146 live sources (63 stale, 11 anomalous, 2 thin
pools, 4 without weight dropped); weight 88% perps, 11% tickers, 1% Solana pools. The perp index
median was 128.04.

## Market calendar (`calendar.ts`)

Static NYSE table for 2026-2027: 20 full holidays and early closes (13:00 ET) on 2026-11-27, 2026-12-24
and 2027-11-26. ET uses the US DST rule (second Sunday of March to first Sunday of November, 02:00).
Sessions: regular 09:30-16:00 ET, post-market and the feed until 20:00 ET.

Freeze window (`currentOrNextFreeze`, `checkpoints`): for a last trading day `L` and next trading day
`N` with at least one closed day between them,

- freeze start = `L` 20:00 ET,
- **T1** = the day before `N`, 20:00 ET (overnight session resumes, the feed publishes again),
- **T2** = `N` 09:30 ET (regular open).

A normal weekend gives Fri 20:00 → Sun 20:00 → Mon 09:30. A Monday holiday moves T1 to Mon 20:00 and
T2 to Tue 09:30; a Friday holiday starts the freeze on Thursday 20:00; a mid-week holiday is a short
freeze. Phases: `open` (before the freeze), `frozen` (to T1), `between-t1-t2`. This weekend:
freeze 2026-12-12 01:00 UTC, T1 2026-12-14 01:00 UTC (06:30 IST), T2 2026-12-14 14:30 UTC (20:00 IST).

`oracleMode(lastUpdate, now)`: inside the frozen phase an oracle older than 30 min is `frozen`, a
younger one `live` (lag mode); outside it `fresh` or `stale`. `isIdleOracle(lastUpdate, now)`: no
update for 7 days (`ORACLE_IDLE_SEC`, longer than any market closure) marks an idle reserve; no gap is
computed against it.

## Loan health (`health.ts`)

For collateral legs `i` (amount `n_i`, price `p_i`, liquidation threshold `θ_i`) and debt legs (amount,
price, Kamino borrow factor `bf`, default 1):

    D = Σ amount × price × bf
    A = Σ n_i p_i θ_i
    H = A / D                      (liquidatable when H < 1; no debt → null)
    p*_j = (D − Σ_{i≠j} n_i p_i θ_i) / (n_j θ_j)     (null when ≤ 0)
    distance = S / p* − 1

`viewLoan` gives health now (oracle prices), at shadow (stock legs at `S`), and conservative (stock legs
at the band low), plus each stock's liquidation price with the other stocks at shadow. Non-stock
collateral keeps its oracle price. Borrow capacity uses each leg's max LTV (default θ). Risk colours:
safe `H ≥ 1.15`, watch `1 ≤ H < 1.15`, at risk `H < 1`.

## Probability of liquidation (`probability.ts`)

- Standardised error `z = ln(R / S) / σ`, `R` the reference price at the checkpoint, `S` the shadow
  price `t` hours before, `σ` the stock's weekend volatility `stdev(ln(Mon open / Fri close))`.
- `F` = empirical distribution of `z`, one per bucket of hours to the checkpoint:
  `[0,2) [2,6) [6,12) [12,24) [24,48) [48,∞)`.
- `z*` (`liquidationZ`): the common move at which `H = 1` with each stock repriced to `S_j e^{z σ_j}`
  (stocks in one loan move together). Bisection on `z ∈ [−40, 40]`.
- `P(T1) = F_bucket(T1)(z*)`; `P(by T2) = max(P(T1), F_bucket(T2)(z*))`.
- Every result carries its sample size; under 100 it is `lowSample`. A Student-t fit by moments sits
  beside it: `ν = 4 + 6 / excess kurtosis` clamped to [2.5, 30], scale `sd × √((ν−2)/ν)`. With an empty
  bucket the shown value is a Student-t prior, `ν = 4`, variance `min(1, max(0.05, h / 65.5))`
  (65.5 h = Fri 16:00 to Mon 09:30).
- `calibrationTable` and `medianAbsError` support the replay's checks.

## Cost if liquidated (`cost.ts`)

    repaid    = D × min(closeFactor, 1)
    seized    = repaid × (1 + bonus)
    penalty   = repaid × bonus
    concession = seized × c            (c from a Jupiter quote, or from depth)
    proceeds  = seized − concession;   shortfall flag when proceeds < repaid
    expected loss = P × (penalty + concession)
    act when expected loss > cheapest fix cost

Depth model (`concessionFromDepth`): linear impact, the marginal price falls 2% per `depth2pct` sold, so
the average concession is `0.01 × sell / depth2pct`, capped at 50%. Quote model
(`concessionFromQuote`): `1 − out_usd / (in × reference price)`.

## Fix sizing (`fix.ts`)

At the conservative shadow price, target `H_t = 1.25`, `A` and `D` as above, `need = H_t D − A`:

    repay from wallet:     x = D − A / H_t
    add collateral:        y = need / θ_add                        (USD)
    repay with collateral: s = need / (H_t (1 − c) − θ_sell)       (USD sold)

`c` = swap cost + flash fee. Selling only helps when `H_t (1 − c) > θ_sell`; otherwise, or when `s`
exceeds the collateral held, the option is marked infeasible with a reason. Costs: network fee for
repay and add; `s × c` plus the fee for repay with collateral. Swap guards (`checkSwapQuote`): price
impact ≤ 2%, quote within 1.5% of the shadow price, quote age ≤ 20 s, slippage cap 50 bps.

## Lender measures (`lender.ts`)

| Measure                | Definition                                                                                                                                                                                                                                     |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `debtAtRisk`           | Σ debt of loans with conservative-shadow health < 1                                                                                                                                                                                            |
| `watchList`            | loans with `1 ≤ H_shadow < 1.15`                                                                                                                                                                                                               |
| `rankLoans`            | all loans by `H_shadow`, lowest first                                                                                                                                                                                                          |
| `scenarioShortfall(g)` | stocks at `O (1 + g)` for g = −5%, −10%, −20%; liquidatable debt; all stock collateral of those loans sold; per stock concession from the depth model on the total sold; shortfall = Σ max(0, debt − proceeds); depth cover = sold / depth2pct |
| `concentration`        | share of debt held by the five largest owners                                                                                                                                                                                                  |
| `stalePriceBorrowing`  | a borrow or withdrawal in the freeze passes at oracle prices (`debt ≤ capacity_oracle`) but not at the shadow (`debt > capacity_shadow`); excess = min(amount, debt − capacity_shadow), totals by wallet                                       |
| `reconcileTotal`       | `                                                                                                                                                                                                                                              | Σ loans / reported − 1 | ≤ 1%` |

## Gap cover (`cover.ts`)

Drop `d = max(0, 1 − settlement / reference close)`. Payout (put spread):

    payout = N × min(max(d − K, 0), W),     max payout = N × W

- Unconditional (`priceCoverUnconditional`): scenarios = the stock's history of
  `r = ln(Mon open / Fri close)`; the Student-t fit on the same returns is evaluated on a 400-point
  quantile grid as the tail check.
- Conditional (`priceCoverConditional`): `r = ln(S / O) + z σ`, `z` from the simulator's bucket for the
  hours to settlement (t fit or prior when thin). In-the-money cover prices near intrinsic.
- Fair value = max(empirical E[payout], Student-t E[payout]); stress = max of the two means over the
  worst 5% of scenarios; load `λ(u) = λ0 (1 + u)²`, `λ0 = 0.25`, `u` = utilisation after the policy.
- **Premium = fair + λ × stress**, rounded up to the cent. The quote also shows P(any payout) and
  `largestGaps` (three largest drops on record).
- Capacity (`capacityCheck`): exposure + max payout ≤ capital, and ≤ the stock's cap.
- `buildQuotePayload`: stock, series, strike and width in bps, notional, premium and max payout in USDC
  base units (6 decimals, decimal strings), expiry, nonce (a u64 as a decimal string). These are the
  integer fields of the program's `BuyCoverArgs`; the signed bytes are the program's binary message
  (domain `UNFRZCV1`, `programs/gap-cover/src/quote.rs`), built by the cover client with the pool,
  series and buyer keys. `canonicalQuoteJson` (sorted keys) is only for logging and off-chain checks.

## Tests

`pnpm --filter @unfreeze/engine test`: every exported function, with recorded inputs (the NVDA freeze
snapshot, NVDAx mint multiplier, Forward Industries holdings) and hand-checked numbers.
`pnpm --filter @unfreeze/engine data-checks` reruns the CoinGecko checks (needs the key).
