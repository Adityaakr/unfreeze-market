# Fix and Cover screens

`/app/fix` and `/app/cover` in `apps/web`, with their route handlers. Server code: `src/lib/fix/server.ts`,
`src/lib/cover/server.ts` (both `server-only`); UI: `src/components/{fix,cover,act}`.

## Fix

Linked from Position as `/app/fix?wallet=<owner>&loan=<loan id>` (optional `&target=`).

| Step | How |
|---|---|
| Size | `@unfreeze/engine` `sizeFixes` at the chosen target health (default 1.25, slider 1.05-2.00) on the conservative shadow price (each stock at its band low). Grade C or a missing shadow sizes at the oracle price and says Unfreeze gives no advice. Swap cost = the Position screen's Jupiter-quote concession (floor 0.30%) + flash fee (Kamino 0.1%). |
| Health after | The change is applied to the engine loan (repay: debt down; add: shares up; repay with collateral: shares sold and debt down by the proceeds after `c`) and restated with `viewLoan`: at oracle, at shadow, at band low. |
| Build + simulate | `POST /api/fix/build` re-reads the loan from chain and calls `@unfreeze/lending` `buildFix` with the sized amount (repay in debt tokens rounded up; add collateral in protocol units = shares / Scaled UI multiplier; repay-with-collateral repays the sale proceeds). The shadow price is passed for grade A/B, which turns on the 1.5% guard. The result: plain-English simulation message, guards (50 bps slippage, 2% impact, 1.5% vs shadow, 20 s quote age), the Jupiter route, and a preview (fee payer, instruction count, size, compute, blockhash, programs called, raw base64 and logs). |
| Sign | Only when the simulation passed, the connected wallet is the loan owner, and the build is fresh (20 s for a swap quote, 60 s otherwise; else "Build again"). The wallet adapter's `sendTransaction` asks the user's wallet to sign and send. The server never signs. |
| After | `GET /api/fix/confirm?sig=` polls the mainnet signature (`src/lib/fix/confirm.ts`: 4 s per RPC, the configured one and then `solana-rpc.publicnode.com`; a poll that fails is asked again for 90 s); on confirmation the loan is re-read with the cache dropped (`/api/fix?...&fresh=1`) and shown before/after with the signature (Solscan), plus a link to price gap cover on what is left. |

Expected loss of waiting (by the binding checkpoint, from Position) sits next to the cost of acting.
Demo mode sizes the recorded loan and never builds a transaction.

Routes: `GET /api/fix?wallet=&loan=&target=&mode=&fresh=1` (plan), `POST /api/fix/build {wallet, loan, kind, target}`,
`GET /api/fix/confirm?sig=`.

## Cover

`/app/cover?stock=&strike=<bps>&width=<bps>&notional=<USDC>`; with `wallet=&loan=` the strike defaults to the loan's
distance to liquidation (1 - p*/oracle of its largest listed stock, rounded to 25 bps) and the notional to that
stock's collateral value.

| Number | Where it comes from |
|---|---|
| Series, reference close, pool room | Devnet gap-cover pool and series (`@unfreeze/cover-client` `fetchPool`, `listSeries`, `capacity`), cached 30 s. The series on sale is the earliest open or frozen one before its settlement. |
| Premium, P(any payout), expected payout | `@unfreeze/engine`: frozen series + grade A/B shadow → `priceCoverConditional` (shadow vs the series' reference close, T2 error buckets, the stock's weekend σ); otherwise `priceCoverUnconditional` on the stock's weekend gaps. Utilisation from the live pool. |
| Payout curve | N × min(max(d − K, 0), W), the program's payoff. |
| Gap distribution, three largest drops | `src/data/cover-gaps.json`, derived from `research/out/gaps.json` by `node apps/web/scripts/cover-gaps.mjs` (weekend and long-weekend gaps, 2016-2026). |

Buying (live only): connect a wallet set to devnet → `POST /api/cover/faucet {wallet}` (1,000 demo USDC and 0.02 SOL
when low; once per 10 min per wallet) → `POST /api/cover/quote` (`issueQuote` with the same pricer, signed by the pool's
quote signer, 90 s expiry, plus the unsigned `buy_cover` transaction) → the wallet signs (`signTransaction`) →
`POST /api/cover/submit` relays it to devnet (only transactions that call the gap-cover program) and confirms →
`GET /api/cover/policies?buyer=` shows the policy. The screen shows `SETTLEMENT_TRUST_NOTE` (stated trust).

Env (Vercel production, never in the repo): `QUOTE_SIGNER_SECRET`, `COVER_FAUCET_SECRET`, `COVER_RPC_URL`.

Checked on 13 Dec 2026: a fresh devnet wallet was funded, quoted (NVDA, N 2,000, K 5%, W 10%, premium 9.33 USDC,
conditional), signed and settled through these routes; the policy read back from chain.

## Styling

Both screens use only the shared design system (docs/design-system.md): `<Hero>` headers, `app-card`
panels, `AppButton`, theme tokens for every colour (charts read `var(--color-*)`), and `RiskBadge`
for health. No colour, font or button style is defined locally, so the screens follow any token
or shell change. Shared form bits live in `apps/web/src/components/act/ui.tsx`.

## Tests

`pnpm --filter @unfreeze/web test:e2e e2e/fix.spec.ts e2e/cover.spec.ts` (desktop and phone): picker, three options with
health after at both prices, drawers, demo build disabled, nothing-to-fix link to cover, API refusals, a live mainnet
build + simulation with the sign bar waiting for the owner's wallet, live devnet pricing and a signed quote, no key in
responses. Screenshots: `firstmate/data/uf-app-fix/shots/`.
