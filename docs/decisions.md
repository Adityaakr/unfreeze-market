# Decisions

One line per decision: date, area, decision, why.

- 2026-12-13 foundation: pnpm workspaces (apps/_, packages/_), TypeScript 5.9 strict with noUncheckedIndexedAccess, Node 22; TS 7 skipped until Next supports it.
- 2026-12-13 foundation: apps/web is Next.js 16 App Router + Tailwind v4 + motion; ESLint 9 flat config (eslint-config-next) in apps/web, shared typescript-eslint config at root for packages.
- 2026-12-13 engine: CoinGecko onchain prices for xStocks/Ondo wrappers are treated as per-share (UI unit) and not divided by the Token-2022 multiplier; only raw-basis quotes are divided (see docs/data-checks.md).
