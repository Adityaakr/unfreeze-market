# Devnet live

The read-only app reads real mainnet loans. Devnet live runs the same product end to end with real
signed transactions, on a devnet replica of Kamino xStocks and Jupiter Lend whose oracle copies the
mainnet oracle. Open it at `/app/devnet`, or flip the header switch from **Mainnet read-only** to
**Devnet live**.

## The flow

Every action is a real devnet transaction signed by the user's own wallet (Phantom, Solflare or
Backpack with its network set to Devnet). The app has no wallet of its own and no "simulate only"
path: each button builds the transaction on the server for the connected wallet, stops with the
reason if devnet would reject it, then asks the wallet to sign and relays it.

1. **Wallet.** Connect your wallet on devnet. Bring a little devnet SOL for fees
   (faucet.solana.com); the app tells you when the wallet has none. "Get replica tokens" mints
   25,000 replica USDC and a few shares of each replica xStock (plus 1,000 cover USDC) to it.
2. **Open a replica loan.** Pick a market, a stock, shares and a target health, then "Deposit and
   borrow": `init_obligation` + `deposit` + `borrow` in one transaction.
3. **Position.** `/app/position?net=devnet&wallet=…` reads the wallet's replica obligations, turns
   them into `@unfreeze/lending` `Loan`s and runs them through the same `buildLoanView` as mainnet:
   health at the oracle, at the shadow price and at the band low, liquidation odds at T1 and T2,
   cost if liquidated, act-when.
4. **Fix.** `/app/devnet/fix` sizes the three fixes with the engine (health 1.25 at the band low);
   each is one signed transaction: `repay`, `repay_with_collateral` (the market buys stock at the
   oracle less 0.5%, the replica of a flash repay plus a Jupiter swap) and `deposit`.
5. **Liquidate.** A replica loan below health 1 shows a Liquidate button: the connected wallet
   repays up to the close factor in replica USDC and receives that value of the loan's largest
   collateral leg plus the bonus, as a liquidator bot would on mainnet. The keeper liquidates only
   loans that stay below 1 for 15 minutes, so users get the first chance.
6. **Cover.** `/app/cover` signs `buy_cover` on the gap-cover program with the same wallet; the
   console's "Your gap cover" lists the wallet's policies and signs `claim` once a series settles.
7. **T1.** When the real Jupiter oracle resumes at T1 (Sunday evening ET) the Jupiter replica starts
   posting CoinGecko's live price again, replica healths move with it, and loans that fall below 1
   can be liquidated. Kamino's oracle stays frozen to about T2, so the Kamino replica does too.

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
  HMAC over the transaction message and a 10-minute expiry). `/api/devnet/submit` relays only a
  signed transaction whose message matches a ticket, and only one that calls `replica_lending` and
  nothing outside the token, ATA, system and compute-budget programs. Stateless, so it holds
  across serverless instances.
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
- Mainnet stays read-only: on mainnet the app only reads and simulates, and Fix signs with the
  user's own wallet.
