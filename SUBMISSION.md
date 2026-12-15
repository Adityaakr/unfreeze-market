# Submission: Long Tail by CoinGecko API × Superteam

- **Track:** Trading & Financial Markets (one track only).
- **Listing:** https://superteam.fun/earn/listing/long-tail-trading-and-financial-markets-with-coingecko-data
- **Deadline:** 15 Dec 2026, 23:59 UTC (16 Dec, 05:29 IST). Results on 22 Dec.
- **Read on:** 13 Dec 2026, from the listing and https://superteam.fun/earn/hackathon/long-tail.
- **Updated:** 15 Dec 2026, against `main` and the live app.

## Status

| Item                                 | State                                                                                                                                                                                  |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Live app                             | https://unfreeze-market.vercel.app, works without a wallet                                                                                                                             |
| Repo                                 | https://github.com/Adityaakr/unfreeze-market, public                                                                                                                                   |
| README sections the listing asks for | Present (see the checklist below)                                                                                                                                                      |
| Screenshots                          | 4 under README "Screens" (retaken 15 Dec at 1440 px from the live app), plus the called shot and Portfolio, in `docs/screenshots/`                                                     |
| Demo video                           | v3 uploaded: https://youtu.be/EO7JNopEtFY (2:57)                                                                                                                                       |
| Called shot, Mon 14 Dec              | Locked 05:45 IST and scored at both reopens: Jupiter Lend 4 of 4 closer, Kamino 4 of 13 ([README](README.md#this-weekend-live-11-14-dec-2026)). No memo transaction or X post was made |
| Submission form                      | Not submitted. The owner submits it.                                                                                                                                                   |

## Owner steps left

1. **Submit** through "Submit Now" on the listing, with the answers below.
2. **Post on X** tagging @coingecko_api and @superteam (the listing's "build in public"), with the
   video and the called-shot result.

## Form answers

These cover everything the listing's "What to submit" names.

**Project name:** Unfreeze

**One line:** The 24/7 price layer for tokenized stocks.

**Short description:** Tokenized stocks trade around the clock, but lending markets price them at
Friday's close all weekend. Unfreeze delivers a live weekend price with a confidence grade, and
scores it in public at every reopen.

**Link to the live app:** https://unfreeze-market.vercel.app

**GitHub repo:** https://github.com/Adityaakr/unfreeze-market

**Demo video:** https://youtu.be/EO7JNopEtFY (2:57)

**Description (about 150 words):**

> Kamino and Jupiter Lend lend against tokenized stocks (xStocks), but their oracles hold
> Friday's close all weekend while the tokens and equity perps keep trading. On 7-8 Nov Nvidia
> fell 7.27% over a weekend while Kamino's oracle held $187.22 for 65 hours. Unfreeze builds a live
> shadow price for 13 stocks from CoinGecko data: perps, exchange tickers and Solana pools,
> converted to per share and combined by a weighted median with a band and a grade. It restates
> every stock-backed loan at that price, projects each one to the unfreeze (T1 Sun 20:00 ET for
> Jupiter Lend, T2 Mon 09:30 ET for Kamino), sizes the smallest fix and simulates it on mainnet
> for the owner's wallet to sign, including as a Blink. Lenders get market-wide debt at risk.
> Every number has a drawer with its formula, inputs and sources. A minute recorder has run
> since 12 Dec, three November weekends replay on the same screens, and before tonight's reopen
> the forecast was hashed and timestamped on Bitcoin through OpenTimestamps, then scored against each
> oracle's first print: closer than the frozen price on 4 of 4 Jupiter Lend markets at the Sunday
> reopen, and on 4 of 13 Kamino stocks at the Monday print, both published as they came out.

**How CoinGecko API is used (short):** Every shadow-price input comes from CoinGecko: equity perps
(`/derivatives`), exchange tickers for the xStock wrappers, and Solana pools and trades
(`/onchain/networks/solana/...`), plus `/rwas` for the asset list. The recorder stores all of them
every minute. One README row per endpoint:
[README → How CoinGecko API is used](README.md#how-coingecko-api-is-used). Live samples:
https://unfreeze-market.vercel.app/app/coingecko

**How Solana is used (short):** It reads Kamino obligations and Jupiter Lend positions, and both
markets' oracles, from mainnet. Token-2022 Scaled UI multipliers convert prices to per share. Fix
transactions are built and simulated on mainnet, then signed by the user's wallet in the app or
through a Solana Action (Blink). Two Anchor programs run on devnet: gap cover, and a lending
program where anyone can open a loan, fix it and buy cover with their own wallet. The called-shot
page can stamp the forecast hash with an SPL Memo from the owner's wallet. [README → How Solana is used](README.md#how-solana-is-used)

**Built during the hackathon:** Yes. It is a new project; the first commit on `main` is dated
12 Dec 2026, 20:44 UTC (13 Dec, 02:14 IST), inside the 1-15 Dec build window.

## What judges look for, and where Unfreeze answers it

| Criterion (listing)                                                 | Where Unfreeze answers it                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Usefulness:** a real problem for a specific user, used next week  | Borrowers and lenders on Kamino and Jupiter Lend stock markets, every weekend: 3,005 stock-backed loans and $15.73M of debt on 13 Dec 10:49 UTC (`/api/lender?market=all`). Next freeze: Fri 18 Dec 20:00 ET. Position, Fix, Alerts and Lender are built for that user.                                                                                                                                                        |
| **CoinGecko data at work:** the data drives the product, used well  | The shadow price exists only because of CoinGecko: on 13 Dec NVDA used 141 live quotes (63 perps, 80 venues, 1 pool), with 49 dropped and the reason shown for each. Per-share units are checked (docs/data-checks.md). Endpoint catalog with call budget at `/app/coingecko`. Attribution on every panel.                                                                                                                     |
| **Execution:** works end to end, a judge can run it from the README | Live app with paste-address and recorded-snapshot modes, no wallet needed. README Quick start plus `.env.example`. `pnpm test` (271 vitest tests in 7 packages) and 29 Rust tests (two programs); GitHub Actions runs typecheck, lint, the vitest suites and the web build on every push. Playwright on production: 53 passed on desktop, 51 on phone, and 5/5 wallet specs (docs/qa-e2e.md). `node scripts/smoke.mjs`: 43/43. |
| **Solana integration:** onchain data, wallets, programs, Actions    | Mainnet reads of Kamino and Jupiter Lend loans and oracles, reconciled to the protocols within 0.003%. Token-2022 multipliers. Fix transactions simulated on mainnet and signed by the user's wallet. Solana Action / Blink at `/api/actions/fix`. Two Anchor programs on devnet: gap cover `8drrAqAg…XXYc` and lending `CSdZJzEJ…Vb7h`, with every Portfolio and Cover flow signed in the user's wallet.                      |
| **Design and demo:** clear UX and a clear 3-minute story            | One design system (docs/design-system.md) and risk colours only through `<RiskBadge>`. The video is the called shot: the forecast is published and hashed before the reopen, then scored on camera (docs/submission/shot-list.md).                                                                                                                                                                                             |
| **Track lens:** are the numbers right, and is the risk handled?     | Every figure opens a provenance drawer. Loans reconcile with each protocol (README → Evidence). Calibration over 75 weekends: shadow 0.38% median error in the last hour against 0.95% frozen. Track record and band coverage are published even where they miss the pass bar (docs/decisions.md, 13 Dec). Grade C gives no advice. Nothing signs mainnet server-side.                                                         |

## Market and business

Measured on 15 Dec 2026 across every chain we could read. Sources and method:
[docs/market.md](docs/market.md). Page: https://unfreeze-market.08quant.workers.dev/market (on the Cloudflare copy; the Vercel link does not have it
until its next release).

- **Market:** $3.47B of tokenized stocks on chain, $915.7B of stock perps traded in November, and
  $31.3M borrowed against tokenized stocks on 5 chains (Kamino, Aave, Morpho, Jupiter Lend). US
  margin accounts hold $1.36T of loans against stocks.
- **TAM, SAM, SOM, per year:** $49.2B of market data spending; $89.0M already paid on chain for
  prices, risk work and cover; $1.2M as our year-three target.
- **Business model:** a price API at $2,500 a month, a lender risk desk from $1,500 a month, and 20%
  of weekend cover premiums. These are planned prices.
- **Not proved:** no customers, revenue or design partners yet, and cover is on devnet.

## Rules checklist (checked 13 Dec 2026)

| Rule                                                     | Result                                                                                                                                                |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Live app link                                            | Pass: https://unfreeze-market.vercel.app; all 10 app screens load (1440×900 sweep, 13 Dec 10:40 UTC)                                                  |
| Public GitHub repo                                       | Pass: public (checked 15 Dec)                                                                                                                         |
| Demo video, 3 minutes at most, viewable by link          | Pass: 2:57, https://youtu.be/EO7JNopEtFY                                                                                                              |
| README: setup steps and `.env.example` with no real keys | Pass: README "Quick start" and "Environment"; `.env.example` holds names only                                                                         |
| README: "How CoinGecko API is used"                      | Pass: one row per endpoint                                                                                                                            |
| README: "How Solana is used"                             | Pass                                                                                                                                                  |
| README: two to four screenshots or GIFs                  | Pass: 4 (Markets, Asset, Position, Replay)                                                                                                            |
| Built during the hackathon                               | Pass: first commit 2026-12-12 20:44 UTC; every author and committer date on `origin/main` falls between 12 and 15 Dec 2026 (UTC)                      |
| CoinGecko data is core                                   | Pass: the shadow price, asset pages and recorder all run on it                                                                                        |
| Uses Solana                                              | Pass: see the criteria table                                                                                                                          |
| CoinGecko attribution wherever data is shown             | Pass: "Data by CoinGecko API" on all 10 screens swept; "not financial advice" on each                                                                 |
| Never commit API keys                                    | Pass: gitleaks found no leaks (13 Dec, at 141 commits); the key value occurs 0 times in `git log -p`; no `CG-` tokens (rechecked 15 Dec at `9b20f3f`) |
| No fabricated results                                    | Every number traces to the recorder, a script or a chain read (AGENTS.md → "How to verify a number end to end")                                       |
| One project, one track                                   | Pass: Trading & Financial Markets only                                                                                                                |
| Not a Builder Kit recipe reskin                          | Pass: original product; no kit recipe code                                                                                                            |

Rerun the secret checks before any push:

```sh
gitleaks git . --log-opts="origin/main" --redact
git log origin/main -p | grep -cE 'CG-[A-Za-z0-9]{15,}'   # expect 0
```

## Files

- Shot list and caption script: [docs/submission/shot-list.md](docs/submission/shot-list.md)
- Screenshots: [docs/screenshots/](docs/screenshots/)
- Called-shot method and timeline: [docs/called-shot.md](docs/called-shot.md)
- QA evidence: [docs/qa-e2e.md](docs/qa-e2e.md), [docs/qa-design.md](docs/qa-design.md)
