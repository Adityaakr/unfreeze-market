# Lending: loan reads, oracle state and fix transactions

`packages/lending` (`@unfreeze/lending`) reads stock-backed loans on Kamino and Jupiter Lend, reports each
market's oracle price and whether it is frozen, and builds the three fixes as unsigned, simulated v0
transactions for the user's wallet. It is server-only (RPC, Buffer, SDKs); import it from route handlers.
It never signs or sends.

Env: `SOLANA_RPC_URL` (defaults to public mainnet `https://api.mainnet-beta.solana.com`, used with
exponential backoff; it supports the filtered `getProgramAccounts` calls below). Optional `JUPITER_API_KEY`
(the public `lite-api.jup.ag` / `api.jup.ag` endpoints work without one).

## API

| Function                                                                           | Returns                                                                                                                                           |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getKaminoWalletLoans(wallet)`                                                     | `Loan[]` across the four Kamino stock markets (obligation addresses from Kamino's API, read by address; `getAllUserObligations` scan as fallback) |
| `getKaminoLoan(market, obligation)`                                                | one `Loan`                                                                                                                                        |
| `getKaminoMarketLoans(market, { stockOnly, withDebtOnly })`                        | every loan in a market (lender view); `stockOnly` uses `getAllObligationsByDepositedReserve` per stock reserve                                    |
| `getKaminoOracleReadings(market)`                                                  | `OracleReading[]` per stock reserve                                                                                                               |
| `getKaminoObligationHistory(market, obligation, start, end)`                       | Kamino's loan metrics history (replays)                                                                                                           |
| `getJupiterWalletLoans(wallet)`                                                    | `Loan[]` from `GET /lend/v1/borrow/positions?users=`                                                                                              |
| `getJupiterVaultLoans(vaultId, { resolveOwners })`                                 | every position in a vault, decoded from chain in batches (1,453 positions in about 1 s)                                                           |
| `getJupiterVaultLoan(vaultId, nftId)`                                              | one position with its owner                                                                                                                       |
| `getJupiterOracleReadings()`                                                       | `OracleReading[]` per stock vault                                                                                                                 |
| `readOracleSnapshot()`                                                             | both protocols' readings                                                                                                                          |
| `getScaledUiConfigs(mints)`                                                        | Token-2022 Scaled UI multiplier per mint                                                                                                          |
| `buildFixOptions(loan, { repayAmount, addCollateralAmount, shadowPricePerShare })` | the three fixes, each built and simulated, or `{ kind, error }` with a plain-English refusal                                                      |
| `buildFix(loan, kind, input)`                                                      | one fix; throws `FixError` with a plain-English message                                                                                           |

`Loan` (see `src/types.ts`) is JSON-safe: decimals are strings. `health = liquidationLtv / ltv`; the loan is
liquidatable below 1. Kamino LTV uses borrow-factor-adjusted debt (as Kamino does). Jupiter Lend prices are
in the vault's borrow token (USDC or JupUSD, both about $1).

### Units (xStocks are Token-2022 Scaled UI mints)

- `amount` = raw / 10^decimals: the unit the lending programs use. `uiAmount = amount x multiplier` = shares,
  what wallets show.
- `priceUsd` is the lending market's price per protocol unit. Price per share = `priceUsd / multiplier`.
  Compare the shadow price (per share) with `pricePerShareUsd`.
- The multiplier in force is `newMultiplier` once `newMultiplierEffectiveTimestamp` has passed. For NVDAx
  that switched on 2 Dec 2026 (1.001701 to 1.002820). Some APIs still show the old `multiplier` field.
  `pendingChange` flags a future change.
- Fix inputs: `repayAmount` is in debt-token units ("100" = 100 USDC), and `addCollateralAmount` is in
  protocol units. To convert shares, use `uiToRaw(ui, decimals, multiplier)` or divide by the multiplier.

## Markets

| Protocol     | Market                                        | Address                                        | Stock collateral                                           |
| ------------ | --------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------- |
| Kamino       | xStocks Market                                | `5wJeMrUYECGq41fxRESKALVcHnNX26TAWy4W98yULsua` | SPYx QQQx HOODx GOOGLx CRCLx TSLAx NVDAx METAx AAPLx MSTRx |
| Kamino       | Sentora xStocks Market                        | `8BNUWRSibVasaAmhYpBCFpGgMisGKfVAf9ho3Cmf6vjr` | QQQx NVDAx SPYx (PYUSD debt)                               |
| Kamino       | Superstate Opening Bell Market                | `CF32kn7AY8X1bW7ZkGcHc4X9ZWTxqKGCJk6QwrQkDcdw` | FWDI ($8.3M supplied) GLXY                                 |
| Kamino       | STRCx Market                                  | `B7a2Dmdnfg8zfZX2814d6Xo6ctxs22jnTuCcjTq5KcPD` | STRCx                                                      |
| Jupiter Lend | vaults 77-80 (USDC debt), 81-84 (JupUSD debt) | see `GET /lend/v1/borrow/vaults`               | TSLAx SPYx QQQx NVDAx                                      |

## Do the oracles freeze on weekends? Yes, on both protocols

Every stock oracle on both protocols was read twice, at 21:01 UTC and 21:14 UTC on Saturday 12 Dec 2026, with
`pnpm --filter @unfreeze/lending oracle-probe`. All 24 prices were identical across the two reads. Raw reads
are kept outside the repo.

| Protocol                    | Last price change                                        | Freeze time (ET)                           | Evidence                                                                                                                                                                            |
| --------------------------- | -------------------------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kamino (all four markets)   | Fri 11 Dec 21:00 UTC (some reserves 01:00/05:00 UTC Sat) | about 16:00 ET, the regular-session close  | Hourly `assetOraclePriceUSD` from `/kamino-market/{m}/reserves/{r}/metrics/history` is flat from Fri 21:00 UTC; the scope account is re-cranked every few minutes at the same price |
| Jupiter Lend (vaults 77-84) | Sat 12 Dec 01:01 to 01:03 UTC                            | 20:02 ET, the end of the overnight session | Chainlink Data Streams report account: `lastUpdateTimestamp` is frozen, market status = 5 (closed) while observations refresh every minute                                          |

Consequences for the app:

- **Cliff mode applies to every market today.** `OracleReading.mode` is `frozen` when the price has not
  changed for 15 minutes, and `live` otherwise. Both are supported, so a market that later adopts a weekend
  feed shows as lag mode automatically.
- **The two protocols freeze at different prices for the same stock.** On Kamino, NVDAx was 127.83, the 16:00
  ET close. On Jupiter Lend it was 128.50, the 20:00 ET overnight close. Always compute the gap against the
  oracle of the loan's own market.
- Kamino's scope timestamp is the crank time, not the price time. The time of the last change comes from
  the hourly history, so it is accurate to the hour.
- The Jupiter Lend report layout is reverse-engineered (price u128 1e18 at byte 150, status u32 at 199, last
  change u64 at 203). Every read is checked against the vault API price, and the reader returns
  `lastPriceChangeTs: null` (mode `unknown`) if they disagree by more than 0.5%.

## Real wallets with stock-backed loans (for tests and the demo)

Kamino xStocks Market (1,406 stock-backed loans with debt):

| Owner                                          | Obligation                                     | Collateral                  | Debt           | Health |
| ---------------------------------------------- | ---------------------------------------------- | --------------------------- | -------------- | ------ |
| `UnsfpGYSj9aBBtvE4Bvn7XHMmv8C258rJr28pKuuSYR`  | `9R8ztDyh1DQaKPh9J8MjsRfqg7MeHGtNrMUPvGiCeuNw` | 4,687 NVDAx                 | 276,643 USDC   | 1.40   |
| `7cD9AW95DgVURohuTy2jZFGVC4pGafSyeR8hieZvTQTc` | `47wNsqpypn5t1nhXW992P3QGRwMDZFbmsvNaMm6vT58N` | 748 SPYx                    | 319,287 USDC   | 1.24   |
| `B8LANB4geri96wXVDuAiKjafDt8hu4SVFa7MvZRqTBwh` | `7mkTfC24B79wuRpgZFP1mt8nCMYtdd2XgJXkN4My1ZFZ` | 30,520 CRCLx + 71,233 MSTRx | 1,859,180 USDC | 1.21   |
| `EtodkEcZwWJiQcbtJeNspmgTr7XNJKXuY7jikr1qttyX` | `2t2S9VDZNGHoDkjCJdBrSn66eNBuby4NRgTX6uBQaSiA` | 1,501 QQQx                  | 378,190 USDC   | 1.83   |
| `mcZ1mSzYWsiCdvBefMLFoBmXeJdMcqo2q3MgJNW16Km`  | `82jSVAhKgyQxwA6WN1gs5Y24viQqXemtTncwRDQHRQWs` | NVDAx + SPYx + TSLAx        | 26 USDC        | 1.02   |
| `Dia6tPTDKpoGhdXUdVcTwf9SCNkGc7MnuDNfShPaq7Da` | `5G1cinTxsLeRbUTUxwjP87TgqSVDysfFcR1NW698tn7q` | 0.70 MSTRx                  | 16.6 USDC      | 1.009  |

Jupiter Lend (loan id `jup:<vault>:<nft>`):

| Owner                                          | Loan         | Collateral | Debt         | Health |
| ---------------------------------------------- | ------------ | ---------- | ------------ | ------ |
| `54JMujhRfdfFq7ixFu6S4LTcThihaxoz6yPzWF8MgJ4Y` | `jup:77:661` | TSLAx      | 30,379 USDC  | 1.03   |
| `WgMeuVeLfH8q4F6U7SMm3Bfd1ZuZ3aimZxyGwhYG9zG`  | `jup:83:288` | QQQx       | 2,613 JupUSD | 1.06   |
| `2zDd1cvGP3yi6pZs3i64HnpDoLZnTWPMrZuP6NCmNDEM` | `jup:81:182` | TSLAx      | 3,417 JupUSD | 1.04   |
| `2JzUVdwUFkrEAkK1XSALjHwuUtiaLpSMXp8XWtcBowQS` | `jup:80:959` | NVDAx      | 32 USDC      | 1.04   |
| `CCVbKGsMyFN8FSyK1R4goBbxPgxAXMT3UAFe6jKKejnr` | `jup:79:302` | QQQx       | 1,633 USDC   | 1.06   |

These were the health figures at the frozen prices on 12 Dec. Re-run `pnpm --filter @unfreeze/lending find-wallets`
for a fresh list.

## Reconciliation (`pnpm --filter @unfreeze/lending reconcile`): passes

Run on 12 Dec 2026 against mainnet:

| Market                 | Loans | Sum of loan debt | Reported borrow | Diff    | LTV checks (within 0.1 pp)                      |
| ---------------------- | ----- | ---------------- | --------------- | ------- | ----------------------------------------------- |
| Kamino xStocks         | 6,423 | $5,871,980       | $5,871,932      | 0.001%  | 6/6 vs Kamino REST `refreshedStats.loanToValue` |
| Kamino Sentora xStocks | 80    | $4,594,183       | $4,594,191      | 0.000%  | 6/6                                             |
| Kamino Opening Bell    | 14    | $2,520,563       | $2,520,513      | 0.002%  | 2/2                                             |
| Kamino STRCx           | 285   | $83,192          | $83,192         | 0.001%  | 6/6                                             |
| Jupiter 77 TSLAx/USDC  | 438   | 317,910          | 317,920         | 0.003%  | 2/2 vs Jupiter REST positions                   |
| Jupiter 78 SPYx/USDC   | 1,453 | 1,443,757        | 1,443,757       | 0.000%  | 4/4                                             |
| Jupiter 79 QQQx/USDC   | 272   | 296,139          | 296,139         | 0.000%  | 3/3                                             |
| Jupiter 80 NVDAx/USDC  | 545   | 296,907          | 296,909         | 0.001%  | 4/4                                             |
| Jupiter 81-84 (JupUSD) | 736   | 407,233          | 407,236         | ≤0.001% | 14/14                                           |

The Kamino LTV check recomputes LTV from our normalised legs (amount x price x borrow factor), independent
of the SDK's stats, and compares it with Kamino's own API. The Jupiter check compares our on-chain decoding
(tick math, an exact bigint port, plus exchange prices) with Jupiter's API amounts. The largest difference
was 0.001 pp.

## Fix builders: all three work on both protocols, and repays pass simulation during the freeze

Every fix is built for the loan owner (no signature needed to build), compiled as a v0 transaction with
lookup tables, and run through `simulateTransaction` (`sigVerify: false`, `replaceRecentBlockhash: true`).
The result is base64 that the wallet signs.

| Option                | Kamino                                                                                                                             | Jupiter Lend                                                                             |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Repay from wallet     | `KaminoAction.buildRepayTxns`                                                                                                      | `getOperateIx` with negative debt                                                        |
| Repay with collateral | `getRepayWithCollIxs` (flash borrow, repay, withdraw, Jupiter swap, flash repay) with a Jupiter `swap/v2/build` quoter and swapper | `getFlashBorrowIx`, `getOperateIx` (withdraw + repay), Jupiter swap, `getFlashPaybackIx` |
| Add collateral        | `KaminoAction.buildDepositTxns`                                                                                                    | `getOperateIx` with positive collateral                                                  |

Simulated on mainnet during the freeze (Sat 12 Dec, 21:30 UTC):

| Loan                                      | Repay from wallet  | Repay with collateral                  | Add collateral                                                    |
| ----------------------------------------- | ------------------ | -------------------------------------- | ----------------------------------------------------------------- |
| Kamino NVDAx `9R8z…Nuw`, repay 100 USDC   | OK, 461 B, 142k CU | OK, 885 B, 432k CU, sells 0.7833 NVDAx | Refused correctly: "The wallet does not hold enough of the token" |
| Jupiter NVDAx `jup:80:959`, repay 10 USDC | OK, 616 B, 140k CU | OK, 902 B, 332k CU, sells 0.0785 NVDAx | Refused correctly (same reason)                                   |

So neither protocol blocks repays during the freeze. Repay with collateral sells into weekend depth: at
the time of the test, 1 NVDAx quoted at 128.3 USDC through GoonFi V2, but a 10,000 NVDAx sale had no route.

Guards (`src/fix/swap.ts`): slippage is capped at 50 bps. Swaps are refused above 2% price impact, or when
the quote per share is more than 1.5% from `shadowPricePerShare` (pass the shadow price to enable this guard;
grade C prices should not be passed). Quotes older than 20 s are re-quoted. Kamino re-quotes inside its
swapper anyway. Refusals and simulation failures come back as plain English (`src/fix/errors.ts`: klend
error codes, Jupiter vault errors, token balance, SOL for fees, compute, slippage).

After the user signs and confirms, re-read the loan with `getKaminoLoan` / `getJupiterVaultLoan` to show the
new state.

## Scripts

`oracle-probe`, `reconcile [--only kamino|jupiter] [--samples N]`, `find-wallets [market]`,
`simulate-fix kamino <market> <obligation> <repay> [shadow]` / `simulate-fix jupiter <vault> <nft> <repay> [shadow]`.
All read mainnet only.
