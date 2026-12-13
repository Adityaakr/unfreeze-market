# Architecture

How Unfreeze is put together, where every number is computed, and what each part is trusted
with. Hand-drawn versions of the first two diagrams are in [diagrams/](diagrams/README.md); the
Mermaid sources below render on GitHub and are the ones to edit.

## 1. System

```mermaid
flowchart TB
  subgraph IN["Data in"]
    direction LR
    CG["CoinGecko API (Analyst)<br/>RWA tickers, equity perps,<br/>Solana pools, OHLCV, trades,<br/>public treasury, WebSocket"]
    SOL["Solana mainnet<br/>Kamino klend reserves + obligations<br/>Jupiter Lend vaults + positions<br/>Token-2022 Scaled UI multipliers"]
    BARS["Yahoo Finance daily bars<br/>(research only)"]
  end

  subgraph STORE["Read and store"]
    direction LR
    REC["apps/recorder on Railway<br/>every minute in the freeze<br/>Postgres + read-only API"]
    LEND["packages/lending<br/>loan and oracle readers<br/>fix builders, simulateTransaction"]
    RES["research/<br/>replays, calibration, 10y gaps"]
  end

  subgraph SERVE["Compute and serve"]
    direction LR
    ENG["packages/engine<br/>pure functions, decimal.js<br/>shadow price, simulator,<br/>fix sizing, cover pricing, calendar"]
    WEB["apps/web on Vercel<br/>screens + JSON API + Blink<br/>llms.txt, openapi.json"]
    ALERT["apps/alerts on Railway<br/>rules, minute evaluator,<br/>Telegram, webhooks"]
  end

  subgraph CHAIN["Users and chain"]
    direction LR
    USER(["Borrower or curator"])
    WALLET["User's wallet<br/>signs every transaction"]
    PROG["programs/gap-cover<br/>Anchor on devnet"]
    KEEP["cover keeper on Railway<br/>settler key, reads Kamino oracle"]
    MAIN["Solana mainnet<br/>lending programs"]
  end

  CG -->|server-side key| REC
  SOL --> REC
  SOL --> LEND
  BARS --> RES
  CG --> RES
  REC -->|read API| WEB
  CG -->|/api/cg, server-only| WEB
  WEB <-->|/api/position, proxy| ALERT
  ALERT -->|alert + Blink link| USER
  LEND --> WEB
  ENG --> WEB
  RES -->|error distribution, gaps| ENG
  WEB --> USER
  WEB -->|unsigned tx, simulated| WALLET
  WALLET -->|fix: sign and send| MAIN
  WALLET -->|buy_cover| PROG
  KEEP -->|mark_freeze, settle, claim, expire| PROG
```

| Part                             | Code                                  | Runs on                                                       | Holds a secret?                                                                     |
| -------------------------------- | ------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Web app and API                  | `apps/web`                            | Vercel, `https://unfreeze-market.vercel.app`                  | `COINGECKO_API_KEY`, `QUOTE_SIGNER_SECRET`, `COVER_FAUCET_SECRET` (server env only) |
| Recorder                         | `apps/recorder`, `packages/coingecko` | Railway service `recorder` + Postgres                         | `COINGECKO_API_KEY`, `DATABASE_URL`                                                 |
| Alerts                           | `apps/alerts`                         | Railway service `alerts`, own tables in the recorder Postgres | `DATABASE_URL`, `ALERTS_API_SECRET`, `TELEGRAM_BOT_TOKEN` (optional)                |
| Engine                           | `packages/engine`                     | imported by web, recorder, cover-client                       | none (pure functions)                                                               |
| Lending readers and fix builders | `packages/lending`                    | imported by web route handlers                                | none (public RPC; never signs)                                                      |
| Cover program                    | `programs/gap-cover`                  | Solana devnet, `8drrAqAg5nXsNYAXkKJVdbE9ac82wNQsaQz5rZuvXXYc` | admin, settler, quote signer keys live off-chain                                    |
| Cover client and keeper          | `packages/cover-client`               | browser-safe client; keeper on Railway                        | `COVER_SETTLER_SECRET` (keeper)                                                     |
| Research                         | `research/`                           | a laptop, by hand                                             | `COINGECKO_API_KEY` for CoinGecko scripts                                           |

## 2. Data flow: from quotes to a screen

```mermaid
flowchart LR
  subgraph CGAPI["CoinGecko API"]
    T["/rwas/{id}/tickers?depth=true"]
    P["/derivatives?rwa_ids=&contract_type=perpetual"]
    PO["/onchain/networks/solana/pools/multi"]
    TR["/public_treasury/{entity}"]
  end
  subgraph CH["Solana mainnet"]
    KR["Kamino Reserve accounts"]
    JV["Jupiter Lend vault oracles"]
    OB["Obligations and positions"]
    MU["Token-2022 multipliers"]
  end
  T & P & PO & TR --> Q[("quotes")]
  KR & JV --> O[("oracle_prices")]
  OB --> L[("loans")]
  MU --> M[("mint_multipliers")]
  Q --> S1["recorder-v1 shadow<br/>(preliminary)"] --> SP[("shadow_prices")]
  Q --> API["recorder read API"]
  O --> API
  L --> API
  SP --> API
  API --> CS["engine computeShadowPrice<br/>per request"]
  CS --> VL["engine viewLoan<br/>health now / shadow / band low"]
  VL --> PR["engine liquidationZ +<br/>probabilityBelow (T1, T2)"]
  PR --> FX["engine sizeFixes,<br/>liquidationCost, shouldAct"]
  CS --> DESK["Desk"]
  VL --> POS["Position"]
  PR --> POS
  FX --> FIX["Fix"]
  CS --> COV["Cover: priceCoverConditional"]
```

The recorder stores raw inputs and a preliminary shadow price so every minute has a number. The
web app recomputes each shadow price with `@unfreeze/engine` from the recorder's quotes on every
request, so the engine is the one reference implementation. Loans for a pasted wallet are read
live from chain by `@unfreeze/lending`, not from the recorder.

## 3. One weekend

```mermaid
gantt
  title A normal weekend (times ET; holidays move both checkpoints)
  dateFormat YYYY-MM-DD HH:mm
  todayMarker off
  axisFormat %a %H:%M
  section Kamino oracle
  Holds the Fri 4pm close until about Mon 9am :crit, 2026-12-11 16:00, 2026-12-14 09:00
  section Jupiter Lend oracle
  Holds the Fri 8pm overnight close (Chainlink 24/5) :crit, 2026-12-11 20:00, 2026-12-13 20:00
  section Token market
  xStocks pools, CEX tickers and equity perps keep trading :active, 2026-12-11 16:00, 2026-12-14 09:30
  section Checkpoints
  T1 Sun 8pm, overnight session and feeds resume :milestone, 2026-12-13 20:00, 0m
  T2 Mon 9.30am, regular open :milestone, 2026-12-14 09:30, 0m
```

- Freeze start, T1 and T2 come from `packages/engine/src/calendar.ts` (static NYSE table for
  2026-2027 with holidays and early closes). A Monday holiday moves T1 to Monday 20:00 and T2 to
  Tuesday 09:30.
- Both protocols were read twice, ten minutes apart, on Sat 12 Dec 2026: every stock oracle was
  frozen (docs/lending.md). Kamino's NVDAx reserves held through Monday morning in all three
  November replays (docs/research.md), so for Kamino loans T2 is the binding checkpoint.
- An oracle that keeps moving inside the freeze is shown as lag mode instead of a cliff
  (`oracleMode` in the engine), so a market that adopts a weekend feed is handled without code
  changes.

## 4. A fix, from click to chain

```mermaid
sequenceDiagram
  autonumber
  actor U as Borrower
  participant W as apps/web
  participant E as packages/engine
  participant L as packages/lending
  participant R as Solana RPC (mainnet)
  participant J as Jupiter Swap API
  participant WA as User's wallet
  U->>W: open /app/fix?wallet=&loan=
  W->>E: sizeFixes(loan at band-low shadow, target 1.25)
  E-->>W: repay x, add y, sell s (feasible or why not)
  U->>W: choose one option
  W->>L: POST /api/fix/build {wallet, loan, kind, target}
  L->>R: re-read the loan (obligation or vault position)
  opt repay with collateral
    L->>J: quote at size (swap/v2/build)
    J-->>L: route, price impact
    L->>L: guards: 50 bps slippage, impact under 2%,<br/>within 1.5% of shadow, quote under 20 s
  end
  L->>R: simulateTransaction (sigVerify off)
  R-->>L: logs, compute, error or OK
  L-->>W: unsigned v0 tx (base64), plain-English result, preview
  W-->>U: sign button only if simulation passed, owner's wallet, fresh build
  U->>WA: approve
  WA->>R: sendTransaction (the server never signs)
  W->>R: GET /api/fix/confirm?sig= (poll)
  W->>L: re-read the loan, show before and after
```

## 5. Gap cover lifecycle (devnet program)

```mermaid
stateDiagram-v2
  direction LR
  [*] --> Open: open_series (admin)<br/>stock, freeze time, settle time
  Open --> Frozen: mark_freeze (settler)<br/>reference close, between freeze and reopen
  Open --> Open: buy_cover (buyer)<br/>signed quote, capacity check, premium in
  Frozen --> Frozen: buy_cover (buyer)
  Frozen --> Settled: settle_series (settler)<br/>first oracle price after Mon 09:30 ET
  Frozen --> Void: void_series (admin)<br/>2 days after settle time, no settlement
  Settled --> Resolved: claim / expire every policy (keeper)
  Void --> Resolved: claim refunds premiums, expire
  Resolved --> [*]: pool unlocked for deposits and withdrawals
```

Each policy pays `N × min(max(d − K, 0), W)` where `d = max(0, 1 − settlement / reference close)`,
and `N × W` is reserved when it is bought, so the pool is always fully collateralised. Deposits and
withdrawals wait while any series is active. Program rules and the 13 Rust tests are in
[cover.md](cover.md).

## Where each formula lives

| Quantity                                    | Function                                                                | File                                                                            | Doc                                                             |
| ------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Per-share price, Token-2022 multiplier      | `effectiveMultiplier`, `toPerShare`                                     | `packages/engine/src/units.ts`                                                  | [engine.md](engine.md#units-unitsts)                            |
| Shadow price, band, grade, gap              | `computeShadowPrice`, `weightedPercentile`, `gapVsOracle`               | `packages/engine/src/shadow.ts`                                                 | [engine.md](engine.md#shadow-price-shadowts)                    |
| Treasury-company shadow value               | `treasuryShadowValue`                                                   | `packages/engine/src/shadow.ts`                                                 | [engine.md](engine.md#shadow-price-shadowts)                    |
| Freeze window, T1, T2, oracle mode          | `currentOrNextFreeze`, `checkpoints`; `oracleMode`                      | `packages/engine/src/calendar.ts`; `packages/engine/src/oracle.ts`              | [engine.md](engine.md#market-calendar-calendarts)               |
| Health, liquidation price, distance         | `viewLoan`                                                              | `packages/engine/src/health.ts`                                                 | [engine.md](engine.md#loan-health-healthts)                     |
| P(liquidated at T1, by T2)                  | `liquidationZ`, `probabilityBelow`                                      | `packages/engine/src/probability.ts`                                            | [engine.md](engine.md#probability-of-liquidation-probabilityts) |
| Cost if liquidated, expected loss, act rule | `liquidationCost`, `expectedLoss`, `shouldAct`                          | `packages/engine/src/cost.ts`                                                   | [engine.md](engine.md#cost-if-liquidated-costts)                |
| Fix sizes and swap guards                   | `sizeFixes`, `checkSwapQuote`                                           | `packages/engine/src/fix.ts`                                                    | [engine.md](engine.md#fix-sizing-fixts)                         |
| Lender measures                             | `debtAtRisk`, `scenarioShortfall`, `stalePriceBorrowing`                | `packages/engine/src/lender.ts`                                                 | [engine.md](engine.md#lender-measures-lenderts)                 |
| Cover premium, payout, quote payload        | `priceCoverConditional`, `priceCoverUnconditional`, `buildQuotePayload` | `packages/engine/src/cover.ts`                                                  | [engine.md](engine.md#gap-cover-coverts)                        |
| Payout on chain                             | program payout; `payout` (bigint, identical)                            | `programs/gap-cover/src/lib.rs`; `packages/cover-client/src/payout.ts`          | [cover.md](cover.md)                                            |
| Alert fire, remind, re-arm                  | `metricValue`, `breached`, `decide`                                     | `apps/alerts/src/rules.ts`                                                      | [alerts.md](alerts.md#rules)                                    |
| Error distribution F, weekend sigma         | `calibration.ts`                                                        | `research/scripts/calibration.ts` writes `research/out/error-distribution.json` | [research.md](research.md#calibrationjson)                      |

## Trust and safety model

- **Keys.** The CoinGecko key is read only on servers (Vercel route handlers, the recorder, the
  research scripts on a laptop). The browser bundle never sees it; Playwright tests assert no
  response carries it. `.env*` files are gitignored except `.env.example`, which holds no values.
- **Mainnet.** Unfreeze reads mainnet and simulates; it never signs a mainnet transaction. Fix
  transactions are built unsigned for the loan owner and signed in the user's own wallet through
  the wallet adapter.
- **Devnet.** The gap-cover program, its demo USDC mint and faucet run on devnet. The quote signer
  key signs quotes on the server; the program verifies the Ed25519 signature before taking a
  premium, and a quote's nonce makes it single-use.
- **Alerts and Blink.** Anyone may set an alert on any wallet (loans are public); a per-rule manage
  token guards test and delete, and listings never show webhook URLs or Telegram chats. The Blink
  POST builds the same simulated fix as the Fix screen and refuses non-owner signers.
- **Stated trust.** On devnet the settler key posts prices it read from Kamino's mainnet oracle.
  That is a trusted role; the Cover screen says so (`SETTLEMENT_TRUST_NOTE`). Production would read
  the oracle account on chain. `void_series` refunds premiums if the settler never acts.
- **Numbers.** Money is `decimal.js` (40 significant digits, half-even); probabilities and
  z-scores are plain numbers. A grade C shadow price is shown grey and never produces advice.
- **Data terms.** Raw CoinGecko responses are not committed. The repo holds derived numbers only
  (`research/out`, the demo snapshot), and every panel with CoinGecko data says "Data by CoinGecko
  API".
