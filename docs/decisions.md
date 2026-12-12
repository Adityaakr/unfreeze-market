# Decisions

One line per decision: date, area, decision, why.

- 2026-12-13 foundation: pnpm workspaces (apps/_, packages/_), TypeScript 5.9 strict with noUncheckedIndexedAccess, Node 22; TS 7 skipped until Next supports it.
- 2026-12-13 foundation: apps/web is Next.js 16 App Router + Tailwind v4 + motion; ESLint 9 flat config (eslint-config-next) in apps/web, shared typescript-eslint config at root for packages.
- 2026-12-13 engine: CoinGecko onchain prices for xStocks/Ondo wrappers are treated as per-share (UI unit) and not divided by the Token-2022 multiplier; only raw-basis quotes are divided (see docs/data-checks.md).
- 2026-12-13 research: daily bars from the Yahoo Finance chart API (free, no key, has dividend events); Stooq CSV is behind a browser proof-of-work check. Only derived gaps and statistics are committed.
- 2026-12-13 research: research/ is a standalone no-dependency Node 22 script folder (not a pnpm workspace package) so it adds nothing to the lockfile; raw API responses are cached in research/.cache (gitignored).
- 2026-12-13 engine: weighted median uses the step definition (average only at an exact 50% tie) so thin sources cannot pull it; grade B = two or more sources and a band of at most 3%.
- 2026-12-13 engine: P(liquidation) solves one common standardised move z* for all stocks in a loan; P(by T2) = max(P(T1), P(T2)); empty buckets use a Student-t prior (nu 4, variance h/65.5).
- 2026-12-13 engine: cover premium = max(empirical, Student-t) expected payout + lambda x worst-5% mean payout, lambda = 0.25 x (1 + utilisation)^2.
- 2026-12-13 web: Satoshi for all text (replaces the template's Onest/Inter), JetBrains Mono for every number; template colours, radii, shadows and motion kept.
- 2026-12-13 web: risk colours safe #12b76a / watch #f79009 / at-risk #f04438 are used only inside RiskBadge; charts use the brand purple; grade C renders grey.
- 2026-12-13 web: breakpoints md 768 / lg 1200 to match the Framer template; app sidebar from lg, tab bar below.
- 2026-12-13 web: template testimonials, logos and metrics replaced with dated, sourced events and real integrations; marketing mocks carry a "Sample data" label and /app placeholders show no numbers.
- 2026-12-13 recorder: deployed on Railway (project unfreeze: recorder + Postgres); the database has no public proxy, so apps/web and research read it through the recorder's read-only API at https://recorder-production-0e34e716.up.railway.app.
- 2026-12-13 recorder: plain fetch client in @unfreeze/coingecko instead of @coingecko/coingecko-typescript: the RWA, derivatives-by-rwa and onchain multi endpoints need exact params, and one shared rate limiter covers every call.
- 2026-12-13 recorder: ticks every minute Fri 19:00 ET to Mon 10:30 ET and every 5 minutes otherwise, to keep the 500k monthly credits for two weekends plus the app; WebSocket OnchainTrade only on the deepest pool per asset, capped at 100k messages a UTC day (30 deep pools measured ~880 messages a minute = ~127k credits a day).
- 2026-12-13 recorder: lending oracles (Kamino reserve price, Jupiter vault oracle) price the raw token: divide by the mint multiplier for per share (STRCx Kamino 102.48 vs perps 92.9, multiplier 1.114). Onchain pool prices are mixed (STRCx pools sit at perp x 1.114), so recorder-v1 picks raw or ui basis per quote against the perp/ticker median.
- 2026-12-13 recorder: ticker weights capped at $2M like pools; Ondo's own venue reports ~$700M of 2% depth and would otherwise set the median alone.
- 2026-12-13 recorder: Kamino obligations decoded straight from getProgramAccounts (debt sums match Kamino's reported borrow total to 0.02%); Jupiter Lend vault loans via @unfreeze/lending every 30 min over a throttled public RPC (sums match each vault's totalBorrow).
- 2026-12-13 cover: gap-cover payoff is a put spread on the drop, N x min(max(d - K, 0), W), with N x W reserved per policy; capacity counts the premium just paid; 8 per-stock cap slots.
- 2026-12-13 cover: quotes are a fixed 180-byte binary message (domain UNFRZCV1, binds program, pool, series, buyer, terms, expiry, nonce) verified through the Ed25519 precompile instruction placed right before buy_cover; the nonce is in the policy PDA so a quote buys once.
- 2026-12-13 cover: cover-client is built on @solana/kit 8 (what klend-sdk and litesvm use) and hands the browser an unsigned base64 wire transaction, so any wallet stack can sign it.
- 2026-12-13 cover: program built with `cargo build-sbf --arch v3`; devnet refuses SBPF v0-v2 deployments (SIMD-0500).
- 2026-12-13 cover: devnet faucet was rate-limited, so 5 devnet SOL (no value) came from the captain's own roster devnet deployer wallet to the new cover deployer.
- 2026-12-13 cover: demo USDC is our own 6-decimal devnet mint with a separate faucet key as mint authority, so the web app can fund judges' wallets without holding the pool admin key.
- 2026-12-13 cover: the settler reads the reference close and settlement price from Kamino's xStocks market reserve (per-share oracle price, @unfreeze/lending) and posts them on devnet; settle refuses until the oracle has printed after the open.
- 2026-12-13 research: Kamino's NVDAx reserves stayed frozen from Fri 16:00 ET to Mon ~09:00 ET in all three November events (65 h), so for Kamino loans T2 is the binding checkpoint; recommend the simulator/Desk treat Kamino as frozen until T2 (see docs/research.md).
- 2026-12-13 cover: after review, deposits and withdrawals wait until no series is active (frozen, or settled with unresolved policies); claims are permissionless into the buyer's own token account so the keeper pays winners and unlocks the pool; admin void_series refunds premiums if the settler fails.
- 2026-12-13 lending: every Kamino and Jupiter Lend stock oracle is frozen on weekends (cliff mode); Kamino holds the 16:00 ET close, Jupiter the 20:00 ET overnight close, so gaps use each loan's own market oracle.
- 2026-12-13 lending: Kamino last-price-change time comes from the hourly reserve history API, because the scope timestamp is the crank time.
- 2026-12-13 lending: Jupiter Lend vault positions are decoded from chain in batches (exact tick-math port), owners via token-account gPA; public mainnet RPC with backoff, no paid RPC needed.
- 2026-12-13 lending: Jupiter Lend fix builder kept (not cut): repay, add collateral and flash repay-with-collateral all simulate during the freeze.
- 2026-12-13 lending: fixes return unsigned base64 v0 transactions simulated with sigVerify off; swaps via Jupiter swap/v2/build (lite-api without key).
- 2026-12-13 deploy: Vercel project `unfreeze` (team adityaakrs-projects), root apps/web, auto-deploys from GitHub main; live at https://unfreeze-market.vercel.app; Vercel Authentication on previews only so production is public.
- 2026-12-13 deploy: no DATABASE_URL on Vercel; the web app reads recorded data through RECORDER_API_URL (the recorder's read-only API) because Railway Postgres has no public proxy.
