# Gap cover

Weekend gap cover pays a borrower or lender when a tokenized stock reopens below a chosen level. It is priced by `@unfreeze/engine` from real weekend data, signed by the Unfreeze server and settled by an Anchor program on Solana devnet.

## Live on devnet

| What                              | Address                                        |
| --------------------------------- | ---------------------------------------------- |
| Program `gap_cover`               | `8drrAqAg5nXsNYAXkKJVdbE9ac82wNQsaQz5rZuvXXYc` |
| Pool (demo USDC)                  | `D3xqND2kuTgbtCi8KqEX5QCbme9keUMrPkQH4JY3dQyG` |
| Pool vault                        | `8FsjskrF98eeczopbtKFy2pcb6BU8WRVfiFoEVW6tPd8` |
| Demo USDC mint (6 decimals)       | `5mPH9VPDKBFgQqbFG2eso5xaNLyuBjCtM9wjjFDYBsie` |
| Admin / upgrade authority         | `A6psJNQHMRZeJKrb33FpR6Po9K3QUwmnXjkwZMZMJP9g` |
| Settler                           | `2Uva7SaWbFrybcFjHnN6yvCpZrFqxae7FgRyD1FroxwB` |
| Quote signer                      | `BVddnFwH1m3i4otRqVZRXWoY8qLf4p6S6ShPjypy7PR3` |
| Faucet (demo USDC mint authority) | `Aa6LHgcYd6cHCmTrZBYttDHhPHL4NieromMwXvcaA4NJ` |

The pool holds 1,000,000 demo USDC of underwriter capital. NVDA, TSLA, SPY, QQQ, AAPL, GOOGL, MSTR and META are listed with a 250,000 USDC exposure cap each. Series for the weekend of 11 to 14 December 2026 (freeze Fri 20:00 ET, settlement Mon 09:30 ET) are open and frozen at the Kamino xStocks oracle's held prices; series for the weekends of 18 to 21 December and 24 to 28 December (Christmas: freeze Thursday) are open for sale. Every address and series is in `packages/cover-client/src/deployments/devnet.json`, which the app imports as `DEVNET_DEPLOYMENT`.

Explorer: https://explorer.solana.com/address/8drrAqAg5nXsNYAXkKJVdbE9ac82wNQsaQz5rZuvXXYc?cluster=devnet

## Contract terms

- Reference close O: the lending oracle's price at the Friday 20:00 ET freeze (`mark_freeze`).
- Settlement price R: the same oracle's first price at or after the Monday 09:30 ET open (`settle_series`).
- Drop d = max(0, 1 − R / O). Strike K and width W are drops in basis points; notional N in USDC.
- Payout = N × min(max(d − K, 0), W). Maximum payout N × W is reserved at purchase.
- Prices on chain are USD per share with 6 decimals; amounts are USDC base units (6 decimals).

## Program (`programs/gap-cover`)

Accounts: `Pool` (vault, capital, shares, locked reserves, frozen-series count, per-stock caps, admin / settler / quote-signer keys), `Series` (stock, freeze and settlement times, reference close, settlement price, status), `Policy` (buyer, notional, strike, width, premium, max payout, claimed flag, payout), `UnderwriterPosition` (shares, lock-up end).

| Instruction                  | Signer                                  | Effect                                                                                                                                      |
| ---------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `init_pool`                  | admin (the program's upgrade authority) | Creates the pool PDA `["pool", mint]` and its vault `["vault", pool]`                                                                       |
| `set_stock_cap`, `set_roles` | admin                                   | Lists a stock / changes its cap (8 slots); rotates settler and quote signer                                                                 |
| `deposit`                    | underwriter                             | Mints shares at pool value; starts a 1 h lock-up; refused while any series is active                                                        |
| `withdraw`                   | underwriter                             | Burns shares; refused while any series is active (frozen, or settled/void with unresolved policies), during lock-up, or beyond free capital |
| `open_series`                | admin                                   | `["series", pool, stock, freeze_ts]`                                                                                                        |
| `mark_freeze`                | settler                                 | Records the reference close, only between the freeze and the reopen; makes the series active                                                |
| `buy_cover`                  | buyer                                   | Verifies the signed quote, checks capacity, takes the premium, creates `["policy", series, buyer, nonce]`                                   |
| `void_series`                | admin                                   | Escape hatch two days after the settlement time if the settler never acted: the series' policies are refunded their premium                 |
| `settle_series`              | settler                                 | Records the settlement price after `settle_ts`                                                                                              |
| `claim`                      | anyone (the keeper)                     | Pays the payout (or, on a void series, the premium) into a token account owned by the buyer, once                                           |
| `expire`                     | anyone                                  | Closes a settled or void policy (rent back to the buyer); an unpaid winner only after the 7-day claim window. The last one unlocks the pool |

Rules enforced on chain:

- No entry or exit at a stale share price: a series is active from its freeze until its last policy is claimed or expired, and deposits and withdrawals wait for zero active series. The keeper resolves every policy right after settlement.
- Fully collateralised: the sum of open policies' max payouts never exceeds pool capital (premium included), and each stock's exposure stays under its cap.
- Signed quotes: the instruction before `buy_cover` must be an Ed25519 precompile instruction with one signature, by the pool's quote signer, over the 180-byte message `"UNFRZCV1" | program | pool | series | buyer | stock[8] | notional u64 | strike_bps u16 | width_bps u16 | premium u64 | expiry i64 | nonce u64` (little-endian), all data inline. The quote binds the buyer, expires, and its nonce is part of the policy address, so it buys once.
- Stated trust: on devnet the settler key posts prices read from the lending market's mainnet oracle. Production would read the oracle account on chain. The Cover screen shows `SETTLEMENT_TRUST_NOTE`.

Build and test (host tests run the real `.so` in LiteSVM with the real token program and Ed25519 precompile):

```sh
cd programs/gap-cover
cargo build-sbf --arch v3      # devnet refuses SBPF v0-v2 deployments (SIMD-0500)
cargo test                     # 13 tests: lifecycle, every instruction, every refusal
anchor idl build -o idl/gap_cover.json && pnpm --filter @unfreeze/cover-client sync-idl
```

Refusals covered by tests (13 Rust tests): missing signature instruction, wrong signer, signature over other terms, quote for another wallet, forged signature bytes, expired quote, replayed nonce, bad terms, over pool capacity, over stock cap, unlisted stock, sales after settlement, double claim, claim with nothing owed, claim into a non-buyer account, deposit while active, freeze after the reopen, cover from an empty pool, init_pool by a non-upgrade-authority, early or non-admin void, expire inside the claim window, rent to a non-buyer, withdraw while frozen, during lock-up, beyond free capital, of someone else's position, non-admin and non-settler calls, out-of-order series steps.

## Client (`packages/cover-client`)

Browser-safe (`@unfreeze/cover-client`), on `@solana/kit` 8:

- `DEVNET_DEPLOYMENT`, `GAP_COVER_PROGRAM_ADDRESS`, `SETTLEMENT_TRUST_NOTE`.
- Readers: `fetchPool`, `fetchSeries`, `fetchPolicy`, `fetchPosition`, `listSeries(rpc, pool)`, `listPolicies(rpc, pool, { buyer, series })`, `fetchUsdcBalance`, `capacity(pool, stock)`.
- Builders: `buildBuyCoverTransaction(rpc, signedQuote, usdcMint)` and `buildClaimTransaction(...)` return an unsigned base64 wire transaction for the wallet to sign; lower-level `getBuyCoverInstructions`, `getClaimInstruction`, `getExpireInstruction`, `getDepositInstruction`, `getWithdrawInstruction`, admin and settler instructions.
- Math: `payout`, `maxPayout`, `dropPpb`, `policyPayout`, `payoutCurve` (bigint, identical to the program).
- `seriesWindow(now)`: freeze, T1 and settlement times from the engine's holiday-aware calendar.
- `signedQuoteToJson` / `signedQuoteFromJson` to pass a quote from a route handler to the browser.

Server-only (`@unfreeze/cover-client/server`):

- `quoteSignerFromEnv()` reads `QUOTE_SIGNER_SECRET` (base58 or solana-keygen JSON array).
- `issueQuote({ signer, pricer, pool, series, buyer, notional, strikeBps, widthBps })` refuses what the program would refuse (terms, settled series, capacity), prices, and signs with a 60 s expiry and a random nonce.
- Pricers wrapping the engine: `historyPricer(logGaps)` (before the freeze, `priceCoverUnconditional` on the stock's weekend gaps from `research/out/gaps.json`) and `conditionalPricer({ referenceClose, shadowPrice, sigma, dist })` (during the weekend, `priceCoverConditional`).
- `fundDemoWallet` mints demo USDC and a little devnet SOL to a judge's wallet (`COVER_FAUCET_SECRET`); `sendAndPoll` confirms without websockets, so it works in route handlers.

A Cover screen route handler: load pool and series with the readers, call `issueQuote` with the pricer, return `signedQuoteToJson(quote)` plus `buildBuyCoverTransaction(...)`; the browser has the wallet sign and send the base64 transaction, then reads the policy back with `listPolicies(rpc, pool, { buyer })`.

## Operating it

Scripts in `packages/cover-client/scripts`, keys from env or a gitignored env file (`COVER_ENV_FILE`):

```sh
pnpm --filter @unfreeze/cover-client devnet:bootstrap            # mint, pool, caps, seed capital (idempotent)
pnpm --filter @unfreeze/cover-client devnet:series NVDA TSLA --weeks 3  # open series for the next freezes
pnpm --filter @unfreeze/cover-client devnet:settler freeze NVDA  # reference close from Kamino's mainnet oracle
pnpm --filter @unfreeze/cover-client devnet:settler settle NVDA  # after Monday 09:30 ET, first price after the open
pnpm --filter @unfreeze/cover-client devnet:faucet <wallet> 1000 # demo USDC for a judge
pnpm --filter @unfreeze/cover-client devnet:keeper [--once]      # the settlement keeper
pnpm --filter @unfreeze/cover-client devnet:e2e NVDA 10000 500 1000  # fund a fresh wallet, quote, buy, read back
```

### Settlement keeper

Railway service `cover-keeper` in the `unfreeze` project (`packages/cover-client/keeper.Dockerfile`, `RAILWAY_DOCKERFILE_PATH`), deploy with `railway up -s cover-keeper` from the repo root. Every minute it lists the pool's series on devnet and, using the settler key only:

- marks the freeze of any open series past its freeze time with Kamino's xStocks oracle price for `<STOCK>x` (held since the freeze, so it is the reference close);
- settles any frozen series past Monday 09:30 ET once that oracle has published at or after the open, with the price it then shows;
- then claims every winning policy into its buyer's USDC account and expires every policy (rent back to buyers), which unlocks the pool.

It never back-fills a freeze after the market reopens and never acts without a price. Status (last pass as JSON): https://cover-keeper-production.up.railway.app/ Variables: `COVER_SETTLER_SECRET`, `COVER_RPC_URL`, `KEEPER_INTERVAL_SEC`, `PORT`. The planner is `planKeeperActions` in `src/keeper.ts` (unit-tested); `runKeeperOnce` can also be called from a cron route.

Env: `COVER_ADMIN_KEYPAIR`, `COVER_SETTLER_KEYPAIR` or `COVER_SETTLER_SECRET`, `COVER_FAUCET_KEYPAIR` or `COVER_FAUCET_SECRET`, `QUOTE_SIGNER_SECRET` or `QUOTE_SIGNER_KEYPAIR`, `COVER_RPC_URL` (default public devnet). No key is in the repo.

First devnet purchase (e2e, 13 Dec 2026): NVDA, 10,000 USDC notional, 5% strike, 10% width, premium 59.17 USDC from 523 weekend gaps (P(any payout) 2.3%), policy `7Gz4mNoyoQPfeMWdHdG4bk56J1aJZRoUkUq5KdiYEro2`, tx https://explorer.solana.com/tx/2yM6Y1F5GA8ZcMA3isx3wituyvgHhScfPBUrQAQGR7NGcmdshCHiMkWnLTSyktt5c57ZJF7ugkKo9qxefXAgPhdy?cluster=devnet

## Review

An independent review of the program (13 Dec 2026) found one high issue (an underwriter could withdraw after settlement, before winners were paid, leaving the loss to others), two medium (risk-free deposits late in the weekend; funds stuck if the settler never acts) and three low (hindsight freeze, open `init_pool`, first-depositor edge). All are fixed by the active-series gate, permissionless claims resolved by the keeper, `void_series`, the freeze deadline, the upgrade-authority check on `init_pool` and the empty-pool check on `buy_cover`. The devnet program was upgraded in place; the account layout did not change.
