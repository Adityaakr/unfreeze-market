# Devnet: where Portfolio and Cover transactions settle

Unfreeze is one app. Every number it shows is live market data: CoinGecko prices and the real
Kamino and Jupiter Lend loans and oracles read from Solana mainnet. Every action a user takes
(open a loan, borrow, repay, add collateral, repay with collateral, buy cover, claim, get test
funds) is a transaction the user's own wallet signs, and it settles on **Solana devnet**: in
Unfreeze's own lending program (`replica_lending`, a copy of each real market's risk parameters)
and the gap-cover program. Test tokens have no value.

The interface does not split into a "mainnet" area and a "devnet" area, and it has no network
switch. It shows the network in one place, a small "Solana devnet" label in the connected wallet's
menu. The wallet's own network setting does not matter, because the server builds each transaction
and relays the signed bytes to devnet (see [Relay and faucet](#relay-and-faucet)). This is the
pattern roster uses (see [What we took from roster](#what-we-took-from-roster)).

| Destination                                                                | What it shows                                                                                                                                   | Network                                                      |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Markets (`/app/desk`, `/app/asset/*`, `/app/position?wallet=`, `/app/fix`) | every stock-backed loan on Kamino and Jupiter Lend, oracle against shadow price, any wallet's real loans and the fix built and simulated for it | mainnet reads and simulation; the owner's wallet signs a Fix |
| Lender risk (`/app/lender`)                                                | every loan in a market at the shadow price                                                                                                      | mainnet reads                                                |
| Portfolio (`/app/portfolio`, `/app/portfolio/fix`)                         | the connected wallet's loans, opening a loan, the three fixes, the wallet's cover policies                                                      | devnet transactions                                          |
| Cover (`/app/cover`)                                                       | the quote from live data; buying and claiming                                                                                                   | devnet transactions                                          |

Old routes redirect: `/app/devnet` to `/app/portfolio`, `/app/devnet/fix` to
`/app/portfolio/fix`, `/app/position?net=devnet&wallet=` to `/app/portfolio?wallet=`, and
`/app/markets` to `/app/desk`. The `uf_net` cookie is no longer read.

## The flow

The app has no wallet of its own and no "simulate only" path: each button builds the transaction
on the server for the connected wallet, stops with the reason if devnet would reject it, then asks
the wallet to sign and relays it.

1. **Wallet.** Connect Phantom, Solflare or Backpack from the top bar. The app opens Portfolio for
   that wallet and keeps it connected on every screen. Bring a little devnet SOL for fees
   (faucet.solana.com); the app tells you when the wallet has none. "Get test funds" (in Portfolio
   and in the wallet menu) sends 25,000 test USDC, a few shares of each xStock and 1,000 USDC for
   cover.
2. **Open a loan.** Pick a market, a stock, shares and a target health, then "Deposit and
   borrow": `init_obligation` + `deposit` + `borrow` in one transaction. The market is a pair of
   cards with Kamino's and Jupiter's marks; the stock is a list with each xStock's logo and the
   wallet's balance (`src/components/devnet/pickers.tsx`, a radio group and a listbox, both
   keyboard-driven). The summary shows the oracle price with its frozen or publishing state, the
   collateral value, the USDC borrow and the health on `HealthScale`. Balances drop trailing zeros
   (`fmtAmount`).
3. **Your loans.** `/app/portfolio?wallet=…` reads the wallet's obligations, turns them into
   `@unfreeze/lending` `Loan`s and runs them through the same `buildLoanView` as a mainnet loan:
   health at the oracle, at the shadow price and at the band low, liquidation odds at T1 and T2,
   cost if liquidated, act-when.
4. **Fix.** `/app/portfolio/fix` sizes the three fixes with the engine (health 1.25 at the band
   low); each is one signed transaction: `repay`, `repay_with_collateral` (the market buys stock at
   the oracle less 0.5%, standing in for a flash repay plus a Jupiter swap) and `deposit`.
5. **Liquidation.** The keeper liquidates loans that stay below health 1 for 15 minutes, so users
   get the first chance to fix. `/api/devnet/liquidate` lets any wallet liquidate sooner: it repays
   up to the close factor and receives that value of the loan's largest collateral leg plus the
   bonus, as a liquidator bot would on mainnet.
6. **Cover.** `/app/cover` signs `buy_cover` on the gap-cover program with the same wallet;
   Portfolio's "Your gap cover" lists the wallet's policies with what a settled series owes each
   (`policyPayout`, the program's formula) and signs `claim` only when that is above zero (the
   program refuses a claim of nothing). The settlement keeper also pays winners and closes every
   policy of a settled series on its next pass.
7. **T1.** When the real Jupiter oracle resumes at T1 (Sunday evening ET) the Jupiter market starts
   posting CoinGecko's live price again, healths move with it, and loans that fall below 1 can be
   liquidated. Kamino's oracle stays frozen to about T2, so the Kamino market does too.

## Pricing: real prices, the real freeze schedule

Every minute the keeper posts each replica feed:

- **When the real market's oracle publishes**, the feed gets CoinGecko's live on-chain price of the
  real xStock (`/onchain/simple/networks/solana/token_price/<mainnet mints>`, one call for all
  six). CoinGecko prices one token, i.e. one share; the feed is per protocol unit, so the keeper
  multiplies by the Scaled UI multiplier. The program stamps `last_change_ts` when the price moves.
- **When the real oracle is frozen** (weekends, holidays), the feed posts the real oracle's held
  price with `market_open = false` and the real oracle's last change time, so the replica freezes
  at the same value and unfreezes at the same moment.
- If CoinGecko has no price, the feed falls back to the real oracle's own price.

The schedule comes from the real oracle (Kamino's Scope feed holds the Friday close to about T2,
Jupiter's holds its Friday evening close and resumes at T1), not from a clock in our code, so a holiday
or an early close behaves as it does on mainnet. The decision is in `feedPrice`
(`packages/replica-client/src/server.ts`) and unit tested.

## Why a replica and not klend on devnet

klend is deployed on devnet, but its prices come from Scope, which is not deployed there, and a
market needs a Scope price account the keeper can drive. Setting up reserves, farms and the oracle
for xStocks on devnet is heavy and would still not freeze like mainnet. `replica_lending` is a
small Anchor program with the parameters that decide a weekend: per-stock LTV, liquidation
threshold and bonus, the market's close factor, an oracle with `market_open` and the real
`last_change_ts`, borrow allowed on a frozen price, health = Σ(value × LT) / debt, liquidation below

1. It is a replica of the risk, not of the protocol code.

## Addresses (devnet)

| What                            | Address                                        |
| ------------------------------- | ---------------------------------------------- |
| Program `replica_lending`       | `CSdZJzEJibe3vGANmYAtY8YPECTbAk6o7CgfcHCxVb7h` |
| Market Kamino xStocks (replica) | `96S5S9dyyZa6moDTeZJz5FTgNmUChN7SVF86fMLf45rS` |
| Market Jupiter Lend (replica)   | `6PVzqLvsZRVQtCfbEyV2dw9e9w6SbkRWCW2UFL6eGwK7` |
| Replica USDC (SPL, 6 decimals)  | `46c5Acpf2vRue1Je5Xm2qyKwAt254TcPSmejch4XKBVw` |
| Keeper                          | `3YkbWehbZ5EXTu9LQFpEByCAW4uw89SoYoo93XBBke9G` |
| Admin                           | `FF8mt3QrrmscHJW2a2vjzVCJoeNzCk7doqg4tHTwnatB` |

Replica stocks are Token-2022 mints with the Scaled UI Amount extension and the mainnet multiplier
(price per share = oracle price / multiplier, as on mainnet). Mints, feeds and every seeded loan are
in `packages/replica-client/src/deployments/devnet.json`.

| Stock | Kamino LTV / LT | Jupiter LTV / LT |
| ----- | --------------- | ---------------- |
| TSLAx | 55% / 65%       | 65% / 75%        |
| NVDAx | 55% / 65%       | 65% / 75%        |
| SPYx  | 73% / 75%       | 75% / 85%        |
| QQQx  | 70% / 72%       | 75% / 85%        |
| MSTRx | 30% / 40%       | not listed       |
| CRCLx | 30% / 40%       | not listed       |

Kamino replica: close factor 20%, bonus 5%. Jupiter replica: close factor 100%, bonus 3%. Both 7% APR.

## Replicas of real loans

`pnpm --filter @unfreeze/replica-client devnet:seed` copies the recorder's riskiest mainnet loans
(`/api/loans`): same market, same stock, same health at the copied oracle; debt is scaled down to at
most $15,000. A loan above the max LTV is opened by lifting the reserve's LTV to its liquidation
threshold, borrowing and restoring it, in one transaction. 14 loans are seeded, 8 of them with
health under 1.06.

## Keeper

`packages/replica-client/scripts/keeper.ts`, on Railway as `replica-keeper`
(https://replica-keeper-production.up.railway.app). Every minute it reads the mainnet Kamino and
Jupiter oracles with `@unfreeze/lending` (`readOracleSnapshot`) and CoinGecko's prices, posts every
replica feed (one transaction per market), then liquidates replica loans that have been below
health 1 for `LIQUIDATION_GRACE_SEC` (900). Its status page reports the last pass, the price source
of each feed and the keeper's SOL, and answers HTTP 503 when the keeper is below `KEEPER_LOW_SOL`
(0.2) or the last pass failed, so an uptime check catches it. Env: `REPLICA_KEEPER_SECRET`,
`COINGECKO_API_KEY`, `KEEPER_INTERVAL_SEC`, `LIQUIDATION_GRACE_SEC`, `PORT`.

## Relay and faucet

- The server builds every transaction for the connected wallet and returns it with a ticket (an
  HMAC over the transaction's intent and a 10-minute expiry). The intent is the fee payer and every
  instruction in order (program, accounts with their signer and writable flags, data), leaving out
  ComputeBudget and Lighthouse instructions and the blockhash: Phantom, Solflare and Backpack add
  a priority fee and unit limit before they sign, Phantom can append Lighthouse guards, and some
  wallets refresh the blockhash. Any other change (an added or dropped instruction, other data,
  accounts or fee payer) breaks the ticket and the relay answers 403 with "Your wallet changed the
  transaction…". `/api/devnet/submit` also relays only a transaction that calls `replica_lending`
  and nothing outside the token, ATA, system, compute-budget and Lighthouse programs, and refuses
  address-lookup-table transactions. Stateless, so it holds across serverless instances. Code:
  `packages/replica-client/src/relay.ts`, tests in `packages/replica-client/test/relay.test.ts`;
  the e2e wallet (`apps/web/e2e/devnet-wallet.ts`) adds a priority fee the way those wallets do.
- `/api/devnet/faucet` mints replica USDC and replica xStocks from the keeper (their mint
  authority), which pays the fees. It sends no SOL: the wallet brings its own, as on mainnet.
  Limits: one per wallet per 5 minutes, five per IP per hour, refused above 200,000 replica USDC.

## What we took from roster

roster (an options venue in this workspace) was read for its devnet design. It has no on-chain
oracle and no CoinGecko pricing, so the oracle above is ours. Adopted: replica mints tied to the
real mainnet mint and priced from it; the always-on keeper with a health endpoint that turns 503
when its wallet runs low; a relay that sends only transactions the server built; per-IP faucet
limits next to per-wallet ones; and browser tests that sign through an injected wallet instead of
mocking the chain. Not adopted: its SOL top-up from the faucet (here the user brings SOL) and its
in-app burner wallet (here the app ships no wallet; the e2e wallet exists only in the tests).

## Running it

```
cd programs/replica-lending && cargo build-sbf --arch v3 && cargo test   # program + LiteSVM tests
pnpm --filter @unfreeze/replica-client test                             # client
REPLICA_ENV_FILE=… pnpm --filter @unfreeze/replica-client devnet:bootstrap  # markets, mints, feeds
REPLICA_ENV_FILE=… pnpm --filter @unfreeze/replica-client devnet:seed
REPLICA_ENV_FILE=… pnpm --filter @unfreeze/replica-client devnet:keeper     # --once for one pass
pnpm --filter @unfreeze/replica-client devnet:status
E2E_DEVNET_WALLET=<keypair.json with devnet SOL> npx playwright test e2e/devnet.spec.ts --project=desktop   # signed flows, in apps/web
E2E_DEVNET_COVER=1 E2E_BASE_URL=https://unfreeze-market.vercel.app …   # + buy cover (needs the cover secrets)
```

`REPLICA_ENV_FILE` points at a file outside the repo with `REPLICA_ADMIN_KEYPAIR` and
`REPLICA_KEEPER_KEYPAIR` (paths to keypair files). The web app needs `REPLICA_KEEPER_SECRET` (the
keeper key: faucet and relay tickets) in `apps/web/.env.local` or the host's env;
`REPLICA_RPC_URL` is optional. The e2e wallet registers itself as a Wallet Standard wallet from the
test (`apps/web/e2e/devnet-wallet.ts`) and signs in Node; its key stays outside the repo.

## Trust

- Devnet only. Replica tokens have no value. The keeper key mints them and posts prices; it is the
  replica's single trusted party, as Scope's and Jupiter's oracle keepers are on mainnet.
- The server never signs for a user. It builds and simulates; the user's wallet signs; the relay
  sends only what the server built (ticket) and only the allowed programs.
- Nothing signs a mainnet transaction for a user: on mainnet the app reads and simulates, and a
  Fix on a real loan is signed by the owner's own wallet.
