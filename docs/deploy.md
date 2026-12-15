# Deploy

Live: **https://unfreeze-market.08quant.workers.dev** (Cloudflare Workers, free plan). The
submitted **https://unfreeze-market.vercel.app** has git deploys off (`vercel.json`). It was
redeployed by hand on 14 Dec 2026 from `main` at 3a3e2aa (the Account redesign and the cover claim fix), after b7f9ad9 and
307dad5 earlier that day (a `git archive` of `main`, linked to the `unfreeze` project, production
deploy from the CLI; smoke 43/43). Releases go to Cloudflare, and to Vercel only by a deliberate
manual deploy like that one.

## Cloudflare Workers (free plan)

`apps/web` builds for Workers with [`@opennextjs/cloudflare`](https://opennext.js.org/cloudflare).
Config: `apps/web/wrangler.jsonc` (worker `unfreeze-market`, static assets, plain vars) and
`apps/web/open-next.config.ts`.

```sh
pnpm install
wrangler login                                   # once, in apps/web (npx wrangler login)
pnpm --filter @unfreeze/web deploy:cf            # build:cf, then opennextjs-cloudflare deploy
pnpm --filter @unfreeze/web preview:cf           # same build, served locally by workerd on :8787
node scripts/smoke.mjs https://unfreeze-market.08quant.workers.dev
```

`build:cf` runs `next build --webpack` with `UNFREEZE_HOST=cloudflare`, bundles the worker, then
`apps/web/scripts/cf-static.mjs` copies the prerendered landing page, `robots.txt` and
`sitemap.xml` into the static assets so they are served without running the Worker.

The Cloudflare build keeps its own webpack cache (`next.config.ts`). Before 16 Dec 2026 it shared one
with the normal build, so a `build:cf` after a `pnpm build` in the same checkout could ship the real
Kamino and Jupiter SDKs. Check `Total Upload` in the deploy output: about 11.4 MiB (2.3 MiB gzip) is
right, about 27.5 MiB means the SDKs are in the worker.

What the Cloudflare build changes (`next.config.ts`, `NEXT_PUBLIC_UNFREEZE_HOST=cloudflare`):

| Area                | Vercel build                                                        | Cloudflare build                                                                                                                                                                                                       |
| ------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@unfreeze/lending` | Kamino and Jupiter Lend SDKs (webpack externals)                    | `src/lib/host/lending-unavailable.ts`: the SDKs are ~9 MB of server code, 3x the free plan's 3 MiB worker limit. Every export rejects with one message; callers fall back to the recorder                              |
| Oracles             | recorder by default (`ORACLE_SOURCE=chain` turns the chain read on) | recorder only                                                                                                                                                                                                          |
| Loans of a wallet   | chain read through the SDKs                                         | Kamino loans from the recorder's loan snapshot (`src/lib/desk/recorder-loans.ts`, every open obligation, revalued every 10 min), with a notice; Jupiter Lend positions (NFTs, no owner in the snapshot) are not listed |
| Fix transactions    | built and simulated on the server                                   | not available (they need the SDKs); the plan and sizes still show                                                                                                                                                      |
| `/api/cg/stream`    | CoinGecko WebSocket hub, 50 s SSE sessions                          | one cached REST snapshot per connection, `retry: 30000`                                                                                                                                                                |

Measured on the deployed worker (13 Dec 2026, `wrangler deploy --dry-run` and `wrangler tail`):
upload 11.0 MiB, **2.27 MiB gzip** (limit 3 MiB; 5.29 MiB before the SDK swap and the removal of
`next/og`); over 45 requests of the smoke run the median CPU time was 28 ms with none stopped. The
free plan's 10 ms CPU limit is enforced with a burst allowance: the landing page now costs nothing,
cached views take tens of ms, and a cold isolate building the Lender view or a wallet's loans takes
200 to 700 ms (it parses the recorder's 4 MB loan snapshot), so a burst of those can still answer
503 (`exceededCpu`). On 15 Dec 2026, under repeated test traffic, `/app/fix` also answered 500 twice
with `Cannot read properties of undefined (reading 'react-rsc')`, an error inside Next's runtime. It
came between CPU stops and cleared on the next request, so the likely cause is an isolate stopped
while loading; that is not proved. Requests to static assets do not count against the 100,000 requests a day.

Solana's public RPC (`api.mainnet-beta.solana.com`, `api.devnet.solana.com`) refuses requests from
Workers ("Your IP or provider is blocked"). Mainnet reads use `https://solana-rpc.publicnode.com`.
For devnet no keyless endpoint tested holds up from Workers (OnFinality's public endpoint and
Omnia answer 429, Tatum allows 5 calls a minute and no `getProgramAccounts`), so the devnet
Portfolio and the gap-cover program read devnet through `COVER_RPC_URL`, a keyed Helius devnet URL
set as a Worker secret (devnet reads only; mainnet reads keep `SOLANA_RPC_URL`). Without it the
code falls back to `https://api.devnet.solana.com`, which Workers cannot reach.

### Variables on Cloudflare

Plain vars live in `wrangler.jsonc`; secrets are set with `npx wrangler secret put NAME` in
`apps/web` (never in the repo). For `wrangler dev` / `preview:cf`, put secrets in
`apps/web/.dev.vars` (gitignored).

| Name                                         | Kind   | Value / source                                                                                                            |
| -------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------- |
| `RECORDER_API_URL`                           | var    | `https://recorder-production-0e34e716.up.railway.app`                                                                     |
| `SOLANA_RPC_URL`                             | var    | `https://solana-rpc.publicnode.com`                                                                                       |
| `COVER_RPC_URL`                              | secret | keyed Helius devnet URL (set; see above)                                                                                  |
| `COINGECKO_API_KEY`                          | secret | CoinGecko Pro key (set)                                                                                                   |
| `REPLICA_KEEPER_SECRET`                      | secret | devnet replica keeper key (set 14 Dec 2026): faucet and relay tickets; without it both answer 503                         |
| `QUOTE_SIGNER_SECRET`, `COVER_FAUCET_SECRET` | secret | devnet cover quote key and demo USDC mint authority (set 14 Dec 2026); without them quotes and "Get test USDC" answer 503 |
| `ALERTS_API_URL`, `ALERTS_API_SECRET`        | secret | optional; without them `/api/alerts` answers `configured: false`                                                          |

`NEXT_PUBLIC_SOLANA_RPC_URL` and `NEXT_PUBLIC_SITE_URL` are read at build time; `build:cf` defaults
the site URL to the workers.dev address, which robots.txt, the sitemap and the social card use.

## Vercel

- Project `unfreeze` in team `adityaakrs-projects` (`prj_tY5Ik8Uy2Ki6TbSh3FG0xbs1FjkM`).
- Git: GitHub `Adityaakr/unfreeze-market`, production branch `main`. Git deploys are off
  (`apps/web/vercel.json`: `"git": { "deploymentEnabled": false }`), so pushes no longer build on
  Vercel; the last production deployment keeps serving.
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
