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
