# End-to-end QA, 13 Dec 2026

This was a judge's-eye pass over every flow. It ran on production (https://unfreeze-market.vercel.app,
recorder https://recorder-production-0e34e716.up.railway.app) and on a local production build
with no CoinGecko key. Each line gives the check, what was run, the result and where the evidence
is. Evidence files sit outside the repository, under `firstmate/data/uf-qa-e2e/`. Bugs found on the
way were fixed and pushed to `main`; they are listed in [Fixes](#fixes-pushed-during-this-pass).

The pass ran on Sunday 13 Dec 2026, between about 07:00 and 10:40 UTC, with the oracles frozen
over the weekend. That is the state the product exists for.

## Checklist

### Test suites

- [x] **`pnpm typecheck && pnpm lint && pnpm test`**: exit 0. The vitest counts are engine 78,
      coingecko 61, replica-client 25, cover-client 24 (+3 skipped until the `.so` is built),
      lending 22, recorder 19 and alerts 12.
- [x] **`pnpm --filter @unfreeze/web build`**: compiles after every change in this pass.
- [x] **Playwright on production, desktop** (`pnpm --filter @unfreeze/web test:e2e` with
      `E2E_BASE_URL` set to production): 53 passed, 3 skipped. The skips are the wallet
      specs, which need `E2E_DEVNET_WALLET`.
- [x] **Playwright on production, phone project**: 51 passed, 5 skipped.
- [x] **Playwright wallet specs** (`E2E_DEVNET_WALLET=<test keypair>`): 5 of 5 passed. They fund
      test tokens, open a loan in Portfolio and sign every fix. With `E2E_DEVNET_COVER=1` the cover
      buy also passed (see [Cover](#cover)).
- [x] **Playwright on localhost with no key and no quote signer**: 48 passed, 5 failed. All 5
      failures are expected without a key: the Market data page shows dashes,
      `/api/cg/usage?sample=key` answers 404, and the cover quote reports that no signer is set.

### Smoke

- [x] **`node scripts/smoke.mjs`**: 43/43 on production and 43/43 on localhost with no key.
      Three GET routes need a parameter. `smoke.mjs` now sends a sample one for each
      (`SAMPLE_QUERY`), so they no longer show up as false 400s.

### Markets (Desk): live numbers against CoinGecko and the markets

- [x] **Shadow price against CoinGecko.** On `/api/desk/NVDA`, all 60 perp quotes marked used
      equal CoinGecko's `/derivatives` price for the same ticker. The shadow price (128.63) equals
      the median of those perps. Grade A, 136 sources.
- [x] **Oracle against the market.** The NVDA oracle was 127.47 per share, the same figure as the
      Kamino xStocks Scope feed the recorder read that minute and the price in the klend-sdk
      reading.
- [x] **GLXY fake gap fixed** (inbox 001). Before: oracle $21.05 against a shadow of $9.36, a gap
      of -55% at grade A. Root cause: the recorder read the reserve's cached `market_price`. The
      Opening Bell GLXY reserve (`4v8hN3Dg…`, $14.93 supplied, no loans) had last been refreshed
      on 2026-10-08. Its Scope feed said $9.32499, the Friday close. After the fix the oracle is
      $9.32499, the gap +0.48%, grade B. Regression test:
      `packages/engine/test/oracle-guard.test.ts`.
- [x] **Guard against implausible gaps.** `guardGrade` sets the grade to C when |gap| is over 25%
      with fewer than 5 sources. `isIdleOracle` drops oracles that have not updated for 7 days.
      Both are applied in the recorder, the web desk, replay, the asset page and Called shot.
- [x] **Recorder fallback.** When the chain read takes more than 6 s, the desk lists every
      market's oracle from the recorder's last 5 minutes, Jupiter vaults included, under the real
      market names. Before the fix it showed one "Recorder oracle" row and Jupiter Lend 0.

### Position: health and LTV against the protocols

- [x] **Jupiter `jup:77:661`**: LTV 0.72583 against the vault API's 0.725828.
- [x] **Kamino `B8LANB…` (xStocks)**: LTV 0.330022 against Kamino's API 0.330025.
- [x] **Kamino `HzJt…` (Sentora)**: LTV 0.691575 against 0.691561.
- [x] **Kamino wallet reads under rate limits.** Obligations are now listed through Kamino's API,
      falling back to `getAllUserObligations`. The kit RPC retries HTTP 429 by status code,
      because the production build hides the code in the message ("Solana error #8100002").

### Fix: builds and simulates (no mainnet signing)

- [x] **Jupiter `jup:77:661`**: all three kinds build v0 transactions of 579 to 901 bytes and
      simulate. Each stops at the token balance ("wallet does not hold enough"), which is expected
      for a wallet we do not own.
- [x] **Kamino `biPXLtxd…` (wallet `54JMuj…`)**: add-collateral (497 bytes, 7 instructions) and
      repay-from-wallet (480 bytes) simulate and stop at the token balance. Repay-with-collateral
      (845 bytes, Jupiter route) is rejected by Kamino itself: "No max LTV 0 assets allowed in
      deposits for repay and withdraw". This obligation holds a deposit in a max-LTV-0 reserve,
      and the screen shows the program's reason. Before the 429 fix, all three answered a raw
      "#8100002".
- [x] **Nothing signs mainnet.** Builders return unsigned transactions simulated with
      `sigVerify: false` (`packages/lending`). The wallet specs sign on the test network only.

### Cover

- [x] **Buy a policy end to end.** A fresh test keypair (evidence `e2e-devnet-wallet.pub`:
      `72eYGYQL…`) used the cover faucet for SOL and test USDC, then bought NVDA cover through the
      UI: $10,000 notional, strike 500 bps, width 1000 bps, premium $47.70, max payout $1,000.
      Policy `81ZiRad9AxHjBjWyFaEcVGsLyP7fPXdEgE7ekzk5MTEW`, series `EhGcRNk5…`, settles
      2026-12-14 14:30 UTC (evidence `cover-policies.json`).
- [x] **Pricing without keys.** Locally with no signer, pricing works and the quote answers 503
      with the reason.

### Lender: totals reconcile

- [x] **`pnpm --filter @unfreeze/lending reconcile`**: 0 failures (evidence
      `reconcile-2026-12-13.log`). Kamino xStocks loan sum 5,853,194.91 against the reported
      5,853,165.65. Sentora, Opening Bell (0.005%) and STRCx (0.002%) agree. Jupiter vaults 77–84
      are within 0.003%. Every sampled LTV matches Kamino's and Jupiter's own APIs.
- [x] **Lender view totals.** The recorder's stored obligation values dated from each loan's last
      refresh, which for some loans was months ago. Opening Bell debt read $3.52M against $2.52M
      reported, xStocks collateral $19.62M against $16.54M, and STRCx debt $50.8k against $83.2k.
      The recorder now revalues every leg at the current reserve state. Repriced debt matched the
      reported totals: xStocks 5,853,166 / 5,853,166, Sentora 4,594,492 / 4,593,963, Opening Bell
      2,520,675 / 2,520,651 and STRCx 83,206 / 83,205. The four obligations that had drifted most
      matched Kamino's API to the dollar. On production after the redeploy, `/api/lender` for Opening
      Bell shows $2,520,669 debt. Its largest loan shows $2.50M debt, $8.28M collateral and health
      1.324, which is 0.40 / 0.30205, Kamino's LTV for it. The xStocks view counts 1,407 loans with
      a stock leg, against 1,106 before: 301 small loans had a stored debt value of $0 and now
      carry their accrued debt.

### Replay and Called shot

- [x] **`/api/replay`** lists 3 events, and each loads 864 timeline rows. The live NVDA replay has
      156 rows and 12 loans.
- [x] **Idle oracle points removed.** GLXY's live series is null over the stale stretch and
      $9.32499 after it. Before the fix, the replay, asset chart and Called shot drew the $21 line.

### Alerts and Solana Action

- [x] **`/actions.json`**: OK.
- [x] **`GET /api/actions/fix`**: 200 with CORS headers, `x-action-version: 2.4`, the mainnet
      `x-blockchain-ids` and 3 links. POST returns the simulation failure for a wallet without the
      token (expected).
- [x] **`/api/alerts`**: `configured: true`; the last evaluation run had no errors. Telegram is off
      because no bot token is set; the inbox and webhooks work.

### Demo mode with no key

- [x] **No key, recorder unreachable** (`RECORDER_API_URL=http://127.0.0.1:9`, no
      `COINGECKO_API_KEY`): every page answers 200. Live endpoints fall back to the snapshot and
      say so.

### UI sweep (production)

- [x] **13 pages at desktop (1440×1000) and phone (412×915)**: all 200, no horizontal overflow, no
      "demo", "replica", "devnet", "NaN" or "undefined" in visible text, and 0 console errors
      (evidence `sweep.log`, `shots/`).
- [x] **Structure** (inbox 001): 5-item sidebar (Markets, Portfolio, Cover, Called shot, Replay,
      plus Alerts and Data sources at the foot), the Markets board, and no test-network section.
      Portfolio no longer shows "(devnet replica)" in market names.

### Secrets

- [x] **gitleaks over the full history** (116 commits at the time): no leaks.
- [x] **Manual greps over every commit**: the key value occurs 0 times, `CG-` tokens 0 times and
      64-byte JSON key arrays 0 times. `-----BEGIN` appears only as text in AGENTS.md.
      `.env.example` holds names only.
- [x] **Production surface**: page HTML, all 27 JS chunks and API responses contain neither the
      key nor the `x-cg-pro-api-key` header name.
- [ ] trufflehog was not installed, so gitleaks plus the greps above stand in for it.

## Fixes pushed during this pass

| Commit    | Fix                                                                                          |
| --------- | -------------------------------------------------------------------------------------------- |
| `fffb33a` | recorder reads the Kamino price from Scope; engine `isIdleOracle` and `guardGrade` (GLXY)    |
| `6308ebe` | smoke sends sample params to the three GET routes that need one                              |
| `a6d562f` | UI copy without "demo" and "devnet" wording                                                  |
| `bf586b1` | e2e locators match visible elements only (streaming SSR and kept routes duplicated test-ids) |
| `5b49f5b` | e2e fixture lint and spec formatting                                                         |
| `67dae68` | Portfolio strips the replica suffix from market names                                        |
| `7ae583e` | Kamino wallet obligations listed through Kamino's API                                        |
| `53881d1` | kit RPC retries 429 by status code; friendly rate-limit message on fix builds                |
| `1744891` | idle oracle points dropped from replay, asset and Called shot series                         |
| `2a4af81` | recorder-fallback note names the market and reads as information                             |
| `be39fe0` | recorder fallback lists every market's oracle, Jupiter vaults included                       |
| `0ced2ad` | recorder revalues Kamino obligations at the current reserve state                            |

## Known risks

- **Public mainnet RPC.** Production's `SOLANA_RPC_URL` is the public endpoint. Back-to-back
  wallet reads and fix builds can hit 429. The app retries and then says so, and Markets falls
  back to the recorder's oracle read. A dedicated RPC URL on Vercel (Helius; `HELIUS_API_KEY` is in
  `.env.example`) would remove the fallback. Setting it needs the owner.
- **Telegram.** There is no `TELEGRAM_BOT_TOKEN` on the alerts service, so the Telegram channel is
  off.
- **Kamino borrow limits after repricing.** These keep the obligation's stored ratio to collateral.
  That is exact for one collateral asset. For an obligation with several collateral assets whose
  prices moved differently since its last refresh, the result is an approximation.
