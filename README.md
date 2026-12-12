# Unfreeze

Weekend risk desk for stock-backed loans on Solana.

Live: **https://unfreeze-market.vercel.app** (works without a wallet; see [docs/deploy.md](docs/deploy.md)).

Lending markets on Kamino and Jupiter Lend hold Friday's stock price from Friday 20:00 ET to Sunday 20:00 ET while tokenized stocks and equity perps keep trading. Unfreeze shows a live CoinGecko-built shadow price next to the frozen oracle price, projects each loan at the unfreeze (T1 Sunday 20:00 ET, T2 Monday 09:30 ET), builds a one-signature fix, prices weekend gap cover settled by a devnet Anchor program, stresses whole markets for lenders and replays past weekends.

Built for the CoinGecko x Superteam "Long Tail" Solana hackathon, Trading & Financial Markets track.

## Repo layout

| Path                                          | What                                                                                   |
| --------------------------------------------- | -------------------------------------------------------------------------------------- |
| `apps/web`                                    | Next.js App Router site, app (`/app`) and API route handlers                           |
| `apps/recorder`                               | Minute recorder into Postgres                                                          |
| `packages/engine`                             | Pure functions: shadow price, simulator, fix sizing, cover pricing, US market calendar |
| `packages/coingecko`                          | Server-only CoinGecko Pro client                                                       |
| `packages/lending`                            | Kamino and Jupiter Lend readers and fix builders                                       |
| `programs/gap-cover`, `packages/cover-client` | Anchor devnet program and TS client                                                    |
| `research`                                    | Replays, calibration, charts                                                           |
| `docs`                                        | Design system, decisions, per-area notes                                               |

## Setup

Requires Node 22 and pnpm 10.

```sh
pnpm install
cp .env.example apps/web/.env.local   # fill in COINGECKO_API_KEY etc.
pnpm dev                              # http://localhost:3000
```

`pnpm build`, `pnpm typecheck`, `pnpm lint` and `pnpm test` run across the workspace.

## How CoinGecko API is used

_To be completed: one row per endpoint and the feature it powers._

## How Solana is used

_To be completed._

Unfreeze measures risk; it is not financial advice.
