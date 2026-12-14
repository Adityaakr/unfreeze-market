# Submission: Long Tail by CoinGecko API × Superteam

- **Track:** Trading & Financial Markets (one track only).
- **Listing:** https://superteam.fun/earn/listing/long-tail-trading-and-financial-markets-with-coingecko-data
- **Deadline:** 15 Dec 2026, 23:59 UTC (16 Dec, 05:29 IST). Results on 22 Dec.
- **Read on:** 13 Dec 2026, from the listing and https://superteam.fun/earn/hackathon/long-tail.

## Status

| Item                                 | State                                                                                                                                                |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Live app                             | https://unfreeze-market.vercel.app, works without a wallet                                                                                           |
| Repo                                 | https://github.com/Adityaakr/unfreeze-market, **private: make it public**                                                                            |
| README sections the listing asks for | Present (see the checklist below)                                                                                                                    |
| Screenshots                          | 4, in `docs/screenshots/`, shown under README "Screens"                                                                                              |
| Demo video                           | Uploaded: https://youtu.be/WzVMaI3DSFE (2:56, voiceover cut, viewable by link)                                                                       |
| Called shot, Mon 14 Dec              | Locked 05:45 IST, revealed and reconciled ([docs/called-shot.md](docs/called-shot.md#the-result-mon-14-dec)). No memo transaction or X post was made |
| Submission form                      | Not submitted. The owner submits it.                                                                                                                 |

## Owner steps, in order

1. **Make the repo public.** The listing asks for "a public GitHub repo". Run
   `gh repo edit Adityaakr/unfreeze-market --visibility public --accept-visibility-change-consequences`,
   or use GitHub settings. The history passed a secret scan on 13 Dec (below).
2. **Upload the video** (YouTube unlisted, Loom or X, viewable by anyone with the link):
   `firstmate/data/uf-submission/video/unfreeze-demo-vo.mp4`. Paste the link into README and the form.
3. **Post on X** tagging @coingecko_api and @superteam (the listing's "build in public"), with the
   video and the called-shot result.
4. **Submit** through "Submit Now" on the listing, with the answers below.

## Form answers (draft)

The form sits behind the Earn login and could not be read. These answers cover everything the
listing's "What to submit" names. Paste the ones the form asks for.

**Project name:** Unfreeze

**One line:** The 24/7 price layer for tokenized stocks.

**Short description:** Tokenized stocks trade around the clock, but lending markets price them at
Friday's close all weekend. Unfreeze delivers a live weekend price with a confidence grade, and
scores it in public at every reopen.

**Link to the live app:** https://unfreeze-market.vercel.app

**GitHub repo:** https://github.com/Adityaakr/unfreeze-market

**Demo video:** `{video link}`

**Tweet / X post:** `{post link}`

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
> the forecast is hashed, timestamped on Bitcoin through OpenTimestamps and then scored against the first print.

**How CoinGecko API is used (short):** Every shadow-price input comes from CoinGecko: equity perps
(`/derivatives`), exchange tickers for the xStock wrappers, and Solana pools and trades
(`/onchain/networks/solana/...`), plus `/rwas` for the asset list. The recorder stores all of them
every minute. One README row per endpoint:
[README → How CoinGecko API is used](README.md#how-coingecko-api-is-used). Live samples:
https://unfreeze-market.vercel.app/app/coingecko

**How Solana is used (short):** It reads Kamino obligations and Jupiter Lend positions, and both
markets' oracles, from mainnet. Token-2022 Scaled UI multipliers convert prices to per share. Fix
transactions are built and simulated on mainnet, then signed by the user's wallet in the app or
through a Solana Action (Blink). An SPL Memo stamps the forecast hash. An Anchor gap-cover
program runs on devnet. [README → How Solana is used](README.md#how-solana-is-used)

**Built during the hackathon:** Yes. It is a new project; every commit is dated 13 Dec 2026, inside
the 1-15 Dec build window.

## What judges look for, and where Unfreeze answers it

| Criterion (listing)                                                 | Where Unfreeze answers it                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Usefulness:** a real problem for a specific user, used next week  | Borrowers and lenders on Kamino and Jupiter Lend stock markets, every weekend: 3,005 stock-backed loans and $15.73M of debt on 13 Dec 10:49 UTC (`/api/lender?market=all`). Next freeze: Fri 18 Dec 20:00 ET. Position, Fix, Alerts and Lender are built for that user.                                                                                                |
| **CoinGecko data at work:** the data drives the product, used well  | The shadow price exists only because of CoinGecko: on 13 Dec NVDA used 141 live quotes (63 perps, 80 venues, 1 pool), with 49 dropped and the reason shown for each. Per-share units are checked (docs/data-checks.md). Endpoint catalog with call budget at `/app/coingecko`. Attribution on every panel.                                                             |
| **Execution:** works end to end, a judge can run it from the README | Live app with paste-address and recorded-snapshot modes, no wallet needed. README Quick start plus `.env.example`. `pnpm test` (vitest in 7 packages) and 13 Rust tests. Playwright on production: 53 passed on desktop, 51 on phone, and 5/5 wallet specs (docs/qa-e2e.md). `node scripts/smoke.mjs`: 43/43.                                                          |
| **Solana integration:** onchain data, wallets, programs, Actions    | Mainnet reads of Kamino and Jupiter Lend loans and oracles, reconciled to the protocols within 0.003%. Token-2022 multipliers. Fix transactions simulated on mainnet and signed by the user's wallet. Solana Action / Blink at `/api/actions/fix`. SPL Memo for the forecast hash. Anchor program on devnet `8drrAqAg…XXYc`.                                           |
| **Design and demo:** clear UX and a clear 3-minute story            | One design system (docs/design-system.md) and risk colours only through `<RiskBadge>`. The video is the called shot: the forecast is published and hashed before the reopen, then scored on camera (docs/submission/shot-list.md).                                                                                                                                     |
| **Track lens:** are the numbers right, and is the risk handled?     | Every figure opens a provenance drawer. Loans reconcile with each protocol (README → Evidence). Calibration over 75 weekends: shadow 0.38% median error in the last hour against 0.95% frozen. Track record and band coverage are published even where they miss the pass bar (docs/decisions.md, 13 Dec). Grade C gives no advice. Nothing signs mainnet server-side. |

## Rules checklist (checked 13 Dec 2026)

| Rule                                                     | Result                                                                                                          |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Live app link                                            | Pass: https://unfreeze-market.vercel.app; all 10 app screens load (1440×900 sweep, 13 Dec 10:40 UTC)            |
| Public GitHub repo                                       | **Open: private.** Owner step 1                                                                                 |
| Demo video, 3 minutes at most, viewable by link          | Cut (2:52); open until the owner uploads it                                                                     |
| README: setup steps and `.env.example` with no real keys | Pass: README "Quick start" and "Environment"; `.env.example` holds names only                                   |
| README: "How CoinGecko API is used"                      | Pass: one row per endpoint                                                                                      |
| README: "How Solana is used"                             | Pass                                                                                                            |
| README: two to four screenshots or GIFs                  | Pass: 4 (Markets, Asset, Position, Replay)                                                                      |
| Built during the hackathon                               | Pass: 141 commits on `origin/main`, every author and committer date 2026-12-13                                  |
| CoinGecko data is core                                   | Pass: the shadow price, asset pages and recorder all run on it                                                  |
| Uses Solana                                              | Pass: see the criteria table                                                                                    |
| CoinGecko attribution wherever data is shown             | Pass: "Data by CoinGecko API" on all 10 screens swept; "not financial advice" on each                           |
| Never commit API keys                                    | Pass: gitleaks over 141 commits found no leaks; the key value occurs 0 times in `git log -p`; no `CG-` tokens   |
| No fabricated results                                    | Every number traces to the recorder, a script or a chain read (AGENTS.md → "How to verify a number end to end") |
| One project, one track                                   | Pass: Trading & Financial Markets only                                                                          |
| Not a Builder Kit recipe reskin                          | Pass: original product; no kit recipe code                                                                      |

Rerun the secret checks before the repo goes public:

```sh
gitleaks git . --log-opts="origin/main" --redact
git log origin/main -p | grep -cE 'CG-[A-Za-z0-9]{15,}'   # expect 0
```

## Files

- Shot list and caption script: [docs/submission/shot-list.md](docs/submission/shot-list.md)
- Screenshots: [docs/screenshots/](docs/screenshots/)
- Called-shot method and timeline: [docs/called-shot.md](docs/called-shot.md)
- QA evidence: [docs/qa-e2e.md](docs/qa-e2e.md), [docs/qa-design.md](docs/qa-design.md)
