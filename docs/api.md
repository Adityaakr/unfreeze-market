# Public API

Everything the Unfreeze screens show is also available as JSON, with no key. Two services expose
it:

| Service  | Base URL                                              | What                                                                                                                                                                           |
| -------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Web app  | `https://unfreeze-market.vercel.app`                  | Desk, Position, Fix and Cover read models, fix transaction builder, devnet cover routes. Route handlers in `apps/web/src/app/api`.                                             |
| Recorder | `https://recorder-production-0e34e716.up.railway.app` | Minute-by-minute raw inputs: every quote, every oracle price, every loan snapshot. Read-only, CORS open. `apps/recorder/src/api.ts`, documented in [recorder.md](recorder.md). |

Machine-readable: [`/openapi.json`](https://unfreeze-market.vercel.app/openapi.json) (OpenAPI 3.1,
source `apps/web/public/openapi.json`), [`/api`](https://unfreeze-market.vercel.app/api) (route
index), [`/llms.txt`](https://unfreeze-market.vercel.app/llms.txt) and
[`/llms-full.txt`](https://unfreeze-market.vercel.app/llms-full.txt).

## Rules every route follows

- **No secrets out.** The CoinGecko key is read only on the server (`packages/coingecko` is
  `server-only`). The e2e suite checks that no response carries it.
- **Nothing is signed for you.** Fix routes return unsigned mainnet transactions for the loan
  owner's wallet. Cover routes act on Solana devnet only, with a demo USDC mint that has no value.
- **Missing is null.** A value that cannot be computed is `null`, never `0`.
- **Every figure carries provenance.** Objects named `prov` hold `{label, formula, inputs,
sources, asOf, note}`: the formula, its inputs, the endpoint or program each input came from,
  and the newest input's time.
- **Two data modes.** `?mode=live` (default) reads the recorder and Solana now; `?mode=demo` reads
  `apps/web/src/data/demo/snapshot.json`, recorded from the live routes on Sat 12 Dec 2026
  mid-freeze. The `uf_mode` cookie sets the same thing. If a live read fails, the response falls
  back to the snapshot and says so in `notice`.
- **Attribution.** Market data is "Data by CoinGecko API". Shadow price, band, grade, gap,
  probabilities, costs and the act/wait verdict are Unfreeze computations, not CoinGecko fields.
- **Not advice.** The numbers measure risk.

## Web app routes

| Method and path           | Parameters                                                                                                                      | Returns                                                                                                                                                                                                                                                                                                      | Code                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| `GET /api`                | none                                                                                                                            | Route index                                                                                                                                                                                                                                                                                                  | `apps/web/src/app/api/route.ts`                             |
| `GET /api/desk`           | `mode`                                                                                                                          | `DeskData`: `clock` (phase, freeze start, T1, T2) and one `DeskRow` per asset: `shadow`, `band`, `grade`, `sources`, `mix`, `oracle`, `gap`, `mode` (frozen or live), `markets[]` (oracle per Kamino market and Jupiter vault), `prov`                                                                       | `src/app/api/desk/route.ts`, `src/lib/desk/load.ts`         |
| `GET /api/desk/{asset}`   | `asset` (NVDA, TSLA, SPY, QQQ, AAPL, GOOGL, META, HOOD, CRCL, MSTR, FWDI, GLXY, STRC), `mode`                                   | `AssetDetail`: the row, every source quote (venue, per-share price, weight, age, basis, used or dropped and why), drop counts, shadow vs oracle series                                                                                                                                                       | `src/app/api/desk/[asset]/route.ts`                         |
| `GET /api/position`       | `wallet`, `mode`                                                                                                                | `PositionData`: each stock-backed loan as a `LoanView` (health now, at shadow and at the band low; liquidation price; P(liquidated) at T1 and by T2 with sample sizes; cost if liquidated; expected loss; three sized fixes; act, wait or no-advice). Without `wallet`: usage and real wallets to try        | `src/app/api/position/route.ts`, `src/lib/desk/position.ts` |
| `GET /api/fix`            | `wallet`, `loan`, `target` (1.05 to 2.00, default 1.25), `mode`, `fresh=1`                                                      | `FixPlan`: the three fixes sized at the conservative shadow price, health after at every price. No transaction                                                                                                                                                                                               | `src/app/api/fix/route.ts`, `src/lib/fix/server.ts`         |
| `POST /api/fix/build`     | `{wallet, loan, kind, target}`; `kind` is `repay-from-wallet`, `repay-with-collateral` or `add-collateral`                      | `FixBuildResult`: plain-English simulation result, guards (50 bps slippage, 2% impact, 1.5% from shadow, 20 s quote age), Jupiter route, preview (fee payer, instructions, size, compute, programs, logs) and the unsigned base64 v0 transaction. 409 in demo mode, 422 when the fix cannot reach the target | `src/app/api/fix/build/route.ts`                            |
| `GET /api/fix/confirm`    | `sig`                                                                                                                           | `{status: confirmed, failed or pending}` for a mainnet signature                                                                                                                                                                                                                                             | `src/app/api/fix/confirm/route.ts`                          |
| `GET /api/cover`          | `stock` (NVDA, TSLA, SPY, QQQ, AAPL, GOOGL, MSTR, META), `strike` and `width` (basis points of drop), `notional` (USDC), `mode` | `CoverView`: premium, fair value, stress term, load, P(any payout), expected and max payout; the devnet series on sale and its reference close; pool capacity; payout curve; the stock's weekend gap histogram and three largest drops                                                                       | `src/app/api/cover/route.ts`, `src/lib/cover/server.ts`     |
| `GET /api/cover/policies` | `buyer` (devnet wallet)                                                                                                         | The wallet's policies on devnet and its demo balances                                                                                                                                                                                                                                                        | `src/app/api/cover/policies/route.ts`                       |
| `POST /api/cover/quote`   | `{stock, strike, width, notional, buyer}`                                                                                       | A quote signed by the pool's quote signer (90 s expiry) and the unsigned devnet `buy_cover` transaction                                                                                                                                                                                                      | `src/app/api/cover/quote/route.ts`                          |
| `POST /api/cover/submit`  | `{tx}` (base64)                                                                                                                 | Relays a wallet-signed transaction to devnet, only if it calls the gap-cover program, and confirms it                                                                                                                                                                                                        | `src/app/api/cover/submit/route.ts`                         |
| `POST /api/cover/faucet`  | `{wallet}`                                                                                                                      | 1,000 demo USDC and 0.02 devnet SOL, once per 10 minutes per wallet, refused above 5,000 demo USDC                                                                                                                                                                                                           | `src/app/api/cover/faucet/route.ts`                         |

Types: `apps/web/src/lib/desk/types.ts`, `apps/web/src/lib/fix/types.ts`,
`apps/web/src/lib/cover/types.ts`, `apps/web/src/lib/provenance.ts`.

## Recorder routes

`/health`, `/status`, `/api/latest`, `/api/shadow?asset=&from=&to=`, `/api/oracle?asset=&from=&to=`,
`/api/quotes?asset=&minute=`, `/api/loans?market=&protocol=`, `/api/ticks?limit=`, `/api/assets`.
Fields and units: [recorder.md](recorder.md#read-api-no-key-needed-cors-open-read-only). Read the
units section there before comparing a recorder price with an oracle price: lending oracles price
the raw token, so divide by the Token-2022 multiplier for per share.

## Worked example: check one number end to end

```sh
B=https://unfreeze-market.vercel.app
# 1. The Desk row for NVDA: shadow price, band, grade, oracle, gap (demo snapshot, so it is stable)
curl -s "$B/api/desk/NVDA?mode=demo" | jq '.row | {shadow, band, grade, oracle, gap}'
# 2. Every quote behind it, with weights and drop reasons
curl -s "$B/api/desk/NVDA?mode=demo" | jq '.sources[:5]'
# 3. The formula and inputs Unfreeze used
curl -s "$B/api/desk/NVDA?mode=demo" | jq '.row.prov.shadow'
# 4. The raw inputs at the same minute, straight from the recorder
curl -s "https://recorder-production-0e34e716.up.railway.app/api/quotes?asset=NVDA" | jq '.rows | length'
# 5. A real wallet's loans projected to the unfreeze
W=$(curl -s "$B/api/position" | jq -r '.demoWallets[0].owner')
curl -s "$B/api/position?wallet=$W&mode=demo" | jq '.loans[0] | {health, probability: .probability.t2.p, act: .act.verdict}'
```

Recompute step 1 yourself with `computeShadowPrice` from `packages/engine/src/shadow.ts` on the
quotes from step 2; [engine.md](engine.md) gives every formula.
