# Devnet live

The read-only app reads real mainnet loans. Devnet live runs the same product end to end with real
signed transactions, on a devnet replica of Kamino xStocks and Jupiter Lend whose oracle copies the
mainnet oracle. Open it at `/app/devnet`, or flip the header switch from **Mainnet read-only** to
**Devnet live**.

## The flow

1. **Wallet.** "Use a demo wallet" makes a keypair in the browser (localStorage, devnet only), or
   connect Phantom, Solflare or Backpack switched to devnet. "Get demo funds" mints 25,000 replica
   USDC, a few shares of each replica stock and 0.05 SOL from the keeper, plus 1,000 cover USDC.
2. **Open a replica loan.** Pick a market, a stock, shares and a target health. The server builds
   `init_obligation` + `deposit` + `borrow`, simulates it on devnet, the wallet signs and the server
   relays it.
3. **Position.** `/app/position?net=devnet&wallet=…` reads the wallet's replica obligations, turns
   them into `@unfreeze/lending` `Loan`s and runs them through the same `buildLoanView` as mainnet:
   health at the oracle, at the shadow price and at the band low, liquidation odds at T1 and T2,
   cost if liquidated, act-when.
4. **Fix.** `/app/devnet/fix` sizes the three fixes with the engine (health 1.25 at the band low)
   and signs each as a real transaction: `repay`, `repay_with_collateral` (the market buys stock at
   the oracle less 0.5%, the replica of a flash repay plus a Jupiter swap) and `deposit`.
5. **Cover.** `/app/cover` signs `buy_cover` on the existing gap-cover program with the same wallet
   (the demo wallet is registered in the app's wallet list).
6. **T1.** The keeper copies the mainnet oracle every minute. While Jupiter's oracle is frozen the
   replica feeds show the Friday close; when it resumes at T1 (Sun 20:00 ET) the replica moves to
   the real price, replica healths move with it, and loans below 1 are liquidated by the keeper.
   Kamino's oracle stays frozen to about T2, so the Kamino replica does too.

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
(https://replica-keeper-production.up.railway.app shows the last pass). Every minute it reads the
mainnet Kamino and Jupiter oracles with `@unfreeze/lending` (`readOracleSnapshot`), posts each price
to its replica feed with `market_open` and the source's last change time, then liquidates any
replica loan below health 1.

## Running it

```
cd programs/replica-lending && cargo build-sbf --arch v3 && cargo test   # program + LiteSVM tests
pnpm --filter @unfreeze/replica-client test                             # client
REPLICA_ENV_FILE=… pnpm --filter @unfreeze/replica-client devnet:bootstrap  # markets, mints, feeds
REPLICA_ENV_FILE=… pnpm --filter @unfreeze/replica-client devnet:seed
REPLICA_ENV_FILE=… pnpm --filter @unfreeze/replica-client devnet:keeper     # --once for one pass
pnpm --filter @unfreeze/replica-client devnet:status
cd apps/web && npx playwright test e2e/devnet.spec.ts --project=desktop   # signed flow in a browser
E2E_DEVNET_COVER=1 E2E_BASE_URL=https://unfreeze-market.vercel.app npx playwright test e2e/devnet.spec.ts --project=desktop  # + cover (needs the cover secrets)
```

`REPLICA_ENV_FILE` points at a file outside the repo with `REPLICA_ADMIN_KEYPAIR` and
`REPLICA_KEEPER_KEYPAIR` (paths to keypair files). The web app needs `REPLICA_KEEPER_SECRET` (the
keeper key, for the faucet) in `apps/web/.env.local` or the host's env; `REPLICA_RPC_URL` is
optional.

## Trust

- Devnet only. Replica tokens have no value. The keeper key mints them and posts prices; it is the
  replica's single trusted party, as Scope's and Jupiter's oracle keepers are on mainnet.
- The server never signs for a user. It builds and simulates; the wallet signs; the relay sends
  only transactions that call `replica_lending` and nothing outside the token, ATA, system and
  compute-budget programs.
- Mainnet stays read-only: on mainnet the app only reads and simulates, and Fix signs with the
  user's own wallet.
