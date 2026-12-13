# Deploy

Live: **https://unfreeze-market.vercel.app**

## Vercel

- Project `unfreeze` in team `adityaakrs-projects` (`prj_tY5Ik8Uy2Ki6TbSh3FG0xbs1FjkM`).
- Git: GitHub `Adityaakr/unfreeze-market`, production branch `main`. Every push to `main` deploys to
  production; other branches get protected preview deploys.
- Root directory `apps/web`, framework Next.js, Node 22.x, pnpm workspaces (install runs at the repo
  root, so `@unfreeze/*` workspace packages resolve). Source outside the root directory is included.
- Domains: `unfreeze-market.vercel.app` (primary), `unfreeze-adityaakrs-projects.vercel.app`.
- Protection: Vercel Authentication on previews only; production is public so judges need no login.

## Environment variables (production and preview, set in Vercel, never in the repo)

| Name                         | Value / source                                        | Used by                                              |
| ---------------------------- | ----------------------------------------------------- | ---------------------------------------------------- |
| `COINGECKO_API_KEY`          | CoinGecko Pro key (sensitive)                         | server-only route handlers via `@unfreeze/coingecko` |
| `RECORDER_API_URL`           | `https://recorder-production-0e34e716.up.railway.app` | recorded shadow prices, oracles, loans               |
| `SOLANA_RPC_URL`             | `https://api.mainnet-beta.solana.com`                 | server-side lending reads, `simulateTransaction`     |
| `NEXT_PUBLIC_SOLANA_RPC_URL` | `https://api.mainnet-beta.solana.com`                 | browser wallet adapter                               |
| `COVER_RPC_URL`              | `https://api.devnet.solana.com`                       | gap-cover devnet calls                               |

`DATABASE_URL` is not set: the recorder's Railway Postgres has no public proxy, so the web app reads
it through the recorder's read-only API (`RECORDER_API_URL`). Cover secrets (`QUOTE_SIGNER_SECRET`,
`COVER_FAUCET_SECRET`) are added when the web app's cover routes need them.

Change a variable: `vercel env add NAME production --scope adityaakrs-projects` (and `preview`),
then redeploy (`vercel redeploy <url>` or push to `main`).

## Checks

```sh
node scripts/smoke.mjs                        # live production
node scripts/smoke.mjs http://localhost:3000  # local
```

It walks `apps/web/src/app`, requests every static page and every `GET` route handler, and fails on
anything but a 200 that renders (title present, no error page, valid JSON for JSON routes; same-site
redirects such as `/app` to `/app/desk` are followed, an off-site redirect means a login wall).
It also checks the no-wallet paths: Desk in demo mode, one asset page, and a pasted address (the
first wallet from `/api/position`'s `demoWallets`) on Position in both demo and live mode.
