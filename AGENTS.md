# AGENTS.md

Instructions for coding agents (and people) working in this repository. Read this before you
change code. The product overview is in [README.md](README.md); the system map is in
[docs/architecture.md](docs/architecture.md).

**Unfreeze** is a weekend risk desk for stock-backed loans on Solana. Lending markets (Kamino,
Jupiter Lend) hold Friday's stock price over the weekend while tokenized stocks and equity perps
keep trading. Unfreeze builds a live shadow price from CoinGecko data, projects each loan to the
unfreeze (T1 Sunday 20:00 ET, T2 Monday 09:30 ET), builds a one-signature fix, prices weekend gap
cover settled by a devnet Anchor program, alerts with a Solana Action (Blink) link to the fix,
and replays past weekends.

- Live app: https://unfreeze-market.vercel.app (machine-readable: `/llms.txt`, `/llms-full.txt`,
  `/openapi.json`, `/api`)
- Recorder: https://recorder-production-0e34e716.up.railway.app (`/health`, `/status`, `/api/*`)
- Cover program (devnet): `8drrAqAg5nXsNYAXkKJVdbE9ac82wNQsaQz5rZuvXXYc`

## Layout

pnpm workspaces, TypeScript strict (`noUncheckedIndexedAccess`), Node 22, pnpm 10.

| Path                    | Package                   | What it is                                                                                                                                                                                                                                 | Doc                                                                                                                                                                                                                        |
| ----------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`              | `@unfreeze/web`           | Next.js 16 App Router: marketing page, the app under `/app` (Desk, Position, Fix, Cover, Alerts, Markets, Asset, CoinGecko; Lender and Replay are placeholders), JSON route handlers under `/api`, the Solana Action at `/api/actions/fix` | [docs/desk.md](docs/desk.md), [docs/fix-cover.md](docs/fix-cover.md), [docs/alerts.md](docs/alerts.md), [docs/coingecko.md](docs/coingecko.md), [docs/design-system.md](docs/design-system.md), [docs/api.md](docs/api.md) |
| `apps/recorder`         | `@unfreeze/recorder`      | Minute recorder into Postgres plus a read-only HTTP API, on Railway                                                                                                                                                                        | [docs/recorder.md](docs/recorder.md)                                                                                                                                                                                       |
| `apps/alerts`           | `@unfreeze/alerts`        | Alert rules, minute evaluator, Telegram bot, webhooks; own tables in the recorder's Postgres, on Railway                                                                                                                                   | [docs/alerts.md](docs/alerts.md)                                                                                                                                                                                           |
| `packages/engine`       | `@unfreeze/engine`        | Pure functions, `decimal.js`: units, shadow price, calendar, health, probability, cost, fix sizing, lender measures, cover pricing                                                                                                         | [docs/engine.md](docs/engine.md)                                                                                                                                                                                           |
| `packages/coingecko`    | `@unfreeze/coingecko`     | Server-only CoinGecko Pro client: REST with one rate limiter, TTL cache, endpoint catalog and call budget, sanitised views, WebSocket                                                                                                      | [docs/recorder.md](docs/recorder.md), [docs/data-checks.md](docs/data-checks.md)                                                                                                                                           |
| `packages/lending`      | `@unfreeze/lending`       | Kamino and Jupiter Lend loan and oracle readers, Token-2022 multipliers, fix transaction builders with simulation                                                                                                                          | [docs/lending.md](docs/lending.md)                                                                                                                                                                                         |
| `programs/gap-cover`    | Rust crate                | Anchor program for weekend gap cover (devnet)                                                                                                                                                                                              | [docs/cover.md](docs/cover.md)                                                                                                                                                                                             |
| `packages/cover-client` | `@unfreeze/cover-client`  | Browser-safe client for the program, server quote signer, devnet scripts, settlement keeper                                                                                                                                                | [docs/cover.md](docs/cover.md)                                                                                                                                                                                             |
| `research`              | none (plain Node scripts) | Replays, calibration, ten years of weekend gaps; writes `research/out` and `research/charts`                                                                                                                                               | [docs/research.md](docs/research.md)                                                                                                                                                                                       |
| `docs`                  | none                      | One file per area, [decisions.md](docs/decisions.md), [architecture.md](docs/architecture.md), [references.md](docs/references.md), [diagrams/](docs/diagrams/README.md)                                                                   |                                                                                                                                                                                                                            |
| `scripts/smoke.mjs`     | none                      | Requests every page and GET route of a deployment                                                                                                                                                                                          | [docs/deploy.md](docs/deploy.md)                                                                                                                                                                                           |

`apps/web/AGENTS.md` adds rules for the Next.js version in use (read
`node_modules/next/dist/docs/` before writing Next.js code).

## Commands

Run from the repo root.

```sh
pnpm install                         # Node 22, pnpm 10 (packageManager pins 10.30.2)
pnpm build                           # every package that has a build (apps/web: next build --webpack)
pnpm typecheck                       # tsc --noEmit in every package
pnpm lint                            # eslint in every package
pnpm test                            # vitest in engine, coingecko, lending, recorder, alerts, cover-client
pnpm dev                             # apps/web on http://localhost:3000
```

One package at a time: `pnpm --filter <package> <script>`.

| Package                  | Scripts beyond typecheck, lint, test                                                                                                                |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@unfreeze/web`          | `dev`, `build`, `start`, `test:e2e` (Playwright; `pnpm --filter @unfreeze/web exec playwright install chromium` first), `demo:snapshot`             |
| `@unfreeze/engine`       | `data-checks` (reruns the CoinGecko checks; needs the key)                                                                                          |
| `@unfreeze/lending`      | `oracle-probe`, `reconcile [--only kamino\|jupiter] [--samples N]`, `find-wallets [market]`, `simulate-fix kamino\|jupiter ...` (all mainnet reads) |
| `@unfreeze/recorder`     | `once` (one tick, then exit), `start`, `dev`, `migrate`                                                                                             |
| `@unfreeze/alerts`       | `once` (one evaluation pass), `start`, `dev`                                                                                                        |
| `@unfreeze/cover-client` | `sync-idl`, `devnet:bootstrap`, `devnet:series`, `devnet:settler`, `devnet:faucet`, `devnet:e2e`, `devnet:keeper`                                   |

Outside pnpm:

```sh
(cd programs/gap-cover && cargo build-sbf --arch v3 && cargo test)   # 13 LiteSVM tests on the real .so
node research/scripts/gaps.ts                                        # no key
node --env-file=.env research/scripts/calibration.ts                 # needs COINGECKO_API_KEY
node scripts/smoke.mjs [base-url]                                    # default: production
node docs/diagrams/author.mjs && node docs/diagrams/render.mjs       # diagrams
node apps/web/scripts/llms.mjs                                       # rebuild public/llms-full.txt
```

Test counts on 13 Dec 2026: engine 63, coingecko 61, cover-client 27, lending 21, recorder 14,
alerts 12 (198 vitest), 13 Rust tests, plus the Playwright suites in `apps/web/e2e`. The 3 cover-client
program tests skip until `programs/gap-cover/target/deploy/gap_cover.so` is built (`cargo build-sbf
--arch v3`).

## Environment

Copy `.env.example` to `.env` (root) or `apps/web/.env.local`. It holds names only. Never commit a
value; `.env*` is gitignored except `.env.example`.

| Variable                                                                              | Needed by                                                        | Without it                                                                                       |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `COINGECKO_API_KEY`                                                                   | recorder, web `/api/cg/*` (server-only), research, `data-checks` | Desk, Position, Fix and Cover still work (they read the recorder's API); `/api/cg/*` has no data |
| `RECORDER_API_URL`                                                                    | web                                                              | defaults to the production recorder, `https://recorder-production-0e34e716.up.railway.app`       |
| `DATABASE_URL`                                                                        | recorder                                                         | recorder cannot start                                                                            |
| `SOLANA_RPC_URL`, `NEXT_PUBLIC_SOLANA_RPC_URL`                                        | web, lending, recorder                                           | defaults to public mainnet RPC (slower, rate-limited)                                            |
| `QUOTE_SIGNER_SECRET`, `COVER_FAUCET_SECRET`, `COVER_SETTLER_SECRET`, `COVER_RPC_URL` | cover routes, keeper                                             | cover pricing works; quotes and the faucet answer 503                                            |
| `ALERTS_API_URL`, `ALERTS_API_SECRET`                                                 | web, alerts service                                              | `/api/alerts` answers `configured: false`                                                        |
| `TELEGRAM_BOT_TOKEN`                                                                  | alerts service                                                   | no Telegram channel; inbox and webhooks still work                                               |

## Invariants (do not break these)

1. **Money is `decimal.js`.** Every dollar amount, price and token amount in `@unfreeze/engine` is a
   `Decimal` (40 significant digits, half-even) and enters as a string. Only probabilities,
   z-scores and volatilities are plain numbers. Numbers become JS numbers only at the display edge.
2. **The CoinGecko key is server-only.** The recorder, the web app's `server-only` route handlers
   (`apps/web/src/lib/cg/server.ts`) and the research scripts read it; `packages/coingecko` throws
   in a browser. Never import `@unfreeze/coingecko` from client code, never put the key in a
   `NEXT_PUBLIC_*` variable, never return it from a route. Web modules that touch servers start
   with `import "server-only"`.
3. **No mainnet signing.** Nothing in this repo signs or sends a mainnet transaction. Fix builders
   return unsigned v0 transactions simulated with `sigVerify: false`; the user's wallet signs.
   Programs deploy to devnet only.
4. **Units are per share.** xStocks are Token-2022 mints with a Scaled UI multiplier. Lending
   oracles price the raw token: divide by the multiplier in force (`effectiveMultiplier`) for per
   share. CoinGecko onchain prices for xStocks are already per share and are not divided again
   (docs/data-checks.md). Compare a shadow price only with the oracle of the loan's own market.
5. **Missing is null, never 0.** A value that cannot be computed is `null` in JSON and renders as a
   dash (`DASH` in `apps/web/src/lib/format.ts`).
6. **Every displayed number has provenance.** Build a `Provenance` (`apps/web/src/lib/provenance.ts`)
   with formula, inputs, sources and time, and wrap the figure in `<NumberDrawer>`.
7. **Grade C gives no advice.** A grade C shadow price renders grey and never drives a fix,
   probability-based verdict or cover recommendation by itself.
8. **Attribution and labels.** Every panel with CoinGecko data shows "Data by CoinGecko API"
   (`<CoinGeckoAttribution>`). Shadow price, band, grade, probabilities and verdicts are Unfreeze's
   computations and must not be presented as CoinGecko fields. Every screen says it measures risk
   and is not financial advice.
9. **Risk colours only through `<RiskBadge>`.** Safe, watch and at-risk colours mean one thing each.
10. **No raw third-party data in git.** Commit derived numbers only (`research/out`, the demo
    snapshot). Raw API responses go to `research/.cache/` (gitignored).
11. **Kamino is frozen to T2.** Kamino's oracle held through Monday morning in every replay, so the
    binding checkpoint for Kamino loans is T2 (docs/research.md). Do not "simplify" it to T1.

## How to verify a number end to end

Pick any figure on a screen, for example NVDA's shadow price on the Desk.

1. Open its drawer in the UI, or read `prov` from the API:
   `curl -s 'https://unfreeze-market.vercel.app/api/desk/NVDA?mode=demo' | jq '.row.prov.shadow'`.
   It names the formula, the inputs and the source endpoints.
2. List the inputs: `.sources` in the same response (venue, per-share price, weight, age, used or
   dropped and why).
3. Get the raw quotes for that minute from the recorder:
   `curl -s 'https://recorder-production-0e34e716.up.railway.app/api/quotes?asset=NVDA'`.
4. Recompute with the engine: `computeShadowPrice` in `packages/engine/src/shadow.ts`, formulas in
   [docs/engine.md](docs/engine.md). The test fixture
   `packages/engine/test/fixtures/nvda-2026-12-12.json` is a recorded mid-freeze minute with the
   expected result (S = 127.970, band 127.940 to 128.230, grade A).
5. For loan figures, compare with the protocol: `pnpm --filter @unfreeze/lending reconcile` checks
   loan sums against each market's reported borrow total and LTVs against Kamino's and Jupiter's
   own APIs.
6. For historical figures, rerun the script named in the dataset's `meta.script`
   (`research/out/*.json`) and diff.

[docs/architecture.md](docs/architecture.md#where-each-formula-lives) maps every quantity to its
function and file.

## Conventions

- **Commits:** short conventional subject (`feat(web): ...`, `fix(lending): ...`, `docs: ...`), no
  body unless essential, no co-author or AI trailers. Small commits; keep `main` green.
- **Decisions:** append one line per decision to [docs/decisions.md](docs/decisions.md):
  `- YYYY-MM-DD area: decision; why.`
- **Docs:** each area keeps its own `docs/<area>.md`. When you change behaviour, update that file
  in the same commit. When you change docs, rebuild `apps/web/public/llms-full.txt` with
  `node apps/web/scripts/llms.mjs`.
- **Formatting:** Prettier (`printWidth` 100, double quotes, trailing commas). `pnpm format:check`.
- **Next.js:** `apps/web` builds with webpack (`next dev --webpack`, `next build --webpack`) because
  Turbopack does not map `@unfreeze/lending`'s `.js` imports back to `.ts`. Kamino and Jupiter SDKs
  are webpack externals on the server (`apps/web/next.config.ts`).
- **Workspace packages ship TypeScript source.** `apps/web` lists them in `transpilePackages`.
- **Secrets scan before every push:** `git diff origin/main --stat` and grep the diff for keys
  (`COINGECKO_API_KEY=`, `CG-`, base58 64-byte secrets, `-----BEGIN`). The hackathon disqualifies a
  leaked key.

## Gotchas that cost time before

- CoinGecko `/onchain/.../trades/range` takes `from` and `to` (unix seconds), not
  `from_timestamp`; paginate with `cursor`, not `page`.
- `/derivatives?rwa_ids=` caps a comma list at 100 rows in total: query one `rwa_id` per call.
- A wrapper is not always the pool's base token: match the side whose id is `solana_<mint>`.
- Kamino's scope timestamp is the crank time, not the price time; the last price change comes from
  the hourly reserve history API.
- The Jupiter Lend Chainlink report layout is reverse-engineered; readings are checked against the
  vault API and return `mode: unknown` if they disagree by more than 0.5%.
- `uuid` 14 is ESM-only and breaks `@solana/web3.js` on Vercel; the root `pnpm-workspace.yaml`
  overrides `rpc-websockets>uuid` to ^11. Do not remove it.
- Devnet refuses SBPF v0-v2 programs: build with `cargo build-sbf --arch v3`.

## Before you say "done"

- `pnpm typecheck && pnpm lint && pnpm test` pass, and `pnpm build` if you touched `apps/web`.
- Every new number has provenance, a unit and a source; every new claim in docs points to a file,
  a script output or a reference in [docs/references.md](docs/references.md).
- No key, keypair or `.env` value in the diff.
