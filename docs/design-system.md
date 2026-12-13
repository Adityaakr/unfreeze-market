# Design system (apps/web)

How to build an Unfreeze screen. There are two looks:

- **App (`/app/*`): dark, premium desk.** Near-black navy canvas, an icon rail, a top bar with
  ⌘K search, a lighter content panel, a gradient hero banner per screen with its own white line-art,
  tab pills with icons, grouped tables with CoinGecko token logos and right-aligned tabular numbers.
  Type is **Geist** (UI) and **Geist Mono** (every number), both via `next/font/google`.
- **Homepage (`/`): light marketing page** recreated from the Framer template (project
  `Pdhek9EbYi3HZ8xetxCi`, read-only). Type is Satoshi + JetBrains Mono. Only the logo is shared.

## Where things live

| Path                                             | What                                                                                                                                                                          |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/globals.css`                            | Every token (`@theme`), the `.theme-app` dark remap, type classes (`t-num`, `t-eyebrow`, `t-section`), `app-card`                                                             |
| `src/app/fonts.ts`                               | Geist + Geist Mono (app), Satoshi + JetBrains Mono (homepage)                                                                                                                 |
| `src/app/app/layout.tsx`                         | App shell: `.theme-app` root, `<Rail>` (lg+), `<TopBar>`, content panel, footer (disclaimer + attribution), `<TabBar>` (below lg)                                             |
| `src/components/app/app-nav.tsx`                 | `Rail`, `TabBar`, `APP_SCREENS`, `SCREEN_ICON`. Screens come from `components/site/nav-links.ts` (`SCREENS` + `APP_EXTRA_SCREENS`)                                            |
| `src/components/app/top-bar.tsx`                 | Search trigger, `FreezeStatus tone="app"`, Connect wallet (`ConnectButton variant="light"`)                                                                                   |
| `src/components/app/command-palette.tsx`         | ⌘K / Ctrl+K / `/` palette: screens, the 13 assets (with logos), real wallets; a pasted address opens Position                                                                 |
| `src/components/app/screen.tsx`                  | `Hero`, `ScreenHeader` (renders `Hero`), `SectionHead`, `ScreenPanel`, `ScreenPlaceholder`                                                                                    |
| `src/components/app/hero-art.tsx`                | Line-art per screen: `desk` (crystal in orbits), `position` (gauge + ladder), `fix` (thawing cube), `cover` (shield arcs), `lender` (vault rings), `replay` (rewinding clock) |
| `src/components/ui/`                             | `Icon` (app icon set), `AppButton`, `Pill`, `TabPills`, `Sparkline`/`Change`, `FreezeStatus`, `useNow`; homepage: `Button`, `Card`, `Reveal`, `Section`…                      |
| `src/components/tokens/token-logo.tsx`           | `TokenLogo` (TSLAx, USDC), `AssetLogo` (NVDA), `ProtocolLogo` (kamino, jupiter), `LogoStack`                                                                                  |
| `src/lib/logos.ts` + `src/data/token-logos.json` | CoinGecko image per asset / token (`pnpm logos`, needs `COINGECKO_API_KEY`)                                                                                                   |
| `src/components/risk/`                           | `PricePair`, `RiskBadge`, `NumberDrawer`, `CoinGeckoAttribution`, `Disclaimer`                                                                                                |
| `src/components/site/logo.tsx`                   | `LogoMark`, `Logo` (mark + wordmark); `public/favicon.svg`, `src/app/opengraph-image.tsx`                                                                                     |
| `src/lib/`                                       | `format.ts` (fmtUsd, fmtCompactUsd, fmtPct, fmtNum, fmtTimeUtc, DASH), `provenance.ts`, `weekend.ts`, `motion.ts`, `cn.ts`                                                    |
| `src/components/site/`, `src/components/mocks/`  | Homepage only. Do not import mocks into `/app` screens.                                                                                                                       |

## Brand

The mark is a faceted crown (the frozen price, cut like ice) that closes into a smooth arc (the
price moving again), crossed by the freeze line, with one hand dropping from it: the moment pricing
resumes. White glyph on a violet → blue → ice tile (`#6a5cff → #4d7dff → #5fd0ff`). The tile is a CSS
gradient (not an SVG gradient id) so several marks on one page never break each other. Wordmark:
"Unfreeze" in the current sans, semibold, tracking −0.035em. It reads at 16 px (favicon) and on both
the light homepage and the dark app.

## Rules

1. **Two prices, always together.** Oracle (frozen) and shadow, same unit (USD per share). Use
   `<PricePair>` in cards; in tables, oracle and shadow are adjacent columns with the band under the
   shadow. Grade C renders grey.
2. **Risk colours only for risk.** `safe` / `watch` / `at-risk` appear only through `<RiskBadge>` (and
   the `watch` tone on a count of loans slipping). Use `healthLevel(h)` (<1 at-risk, <1.15 watch).
   Low confidence: `<RiskBadge muted>`. Price change is ice (up) or muted (down), never green/red.
   Charts and bars use `primary`, `ice`, `sky`.
3. **No dots.** Status pills and badges carry no leading dot: status is text + tint (`Pill`,
   `RiskBadge`, `ModeChip`). Legends use short bar swatches. The freeze chip uses an icon.
4. **Every number opens a drawer.** Wrap figures in `<NumberDrawer provenance={...}>`. A `Provenance`
   is `{ label, formula, inputs: [{name, value, note?}], sources: string[], asOf?, note? }`. `sources`
   names the endpoint, e.g. `CoinGecko /onchain/networks/solana/pools/{pool}/ohlcv` or
   `Kamino klend reserve <pubkey>`.
5. **Numbers in mono, right-aligned in tables.** Add `t-num` (Geist Mono, tabular) to every figure.
   Missing values render `DASH` ("—"); never `NaN`, `0` or a guess. Compact dollars use
   `fmtCompactUsd` (hand-rolled so server and browser agree; `Intl` compact differs and breaks
   hydration).
6. **Logos from CoinGecko.** Assets and tokens render with `AssetLogo` / `TokenLogo` (CoinGecko image
   fields via `token-logos.json`, served through `next/image`, monogram fallback). Protocols use the
   official marks in `public/logos/` on a white tile (`ProtocolLogo`). Add a token: put its id in
   `scripts/token-logos.mjs` and run `pnpm logos`.
7. **Attribution and disclaimer.** The app layout renders "Measures risk, not financial advice" and
   "Data by CoinGecko API". Add `<CoinGeckoAttribution />` next to any section built from CoinGecko
   data. Scores, grades and labels are ours, never presented as CoinGecko fields.
8. **No fake data in `/app`.** Placeholders describe what will be there.
9. **Times** in ET for checkpoints (T1 Sun 20:00 ET, T2 Mon 09:30 ET) and UTC for timestamps.

## Page anatomy

```tsx
// src/app/app/<screen>/page.tsx (server component)
<Hero
  title="Desk"                       // h1; tests find screens by this name
  art="desk"                          // line-art + gradient; defaults from the title
  headline="One line that says what the screen answers."
  sub="One or two sentences of context."
  aside={<ModeToggle mode={mode} />}  // top right
  actions={<AppButton variant="light">Primary action</AppButton>}
  howHref="/#how"                     // "See how it works" link; null hides it
>
  {/* optional: a form inside the banner (WalletEntry variant="hero") */}
</Hero>
<section>
  <SectionHead title="Explore assets" description="Muted one-liner." aside={<CoinGeckoAttribution />} />
  <TabPills items={[{ key: "overview", label: "Overview", icon: "grid", count: 13 }]} value={tab} onChange={setTab} />
  <div className="app-card overflow-hidden">{/* group header (icon tile + title + count), then table */}</div>
</section>
```

Older screens that call `<ScreenHeader title lead actions />` get the hero automatically (lead becomes
the subline, actions go top right).

Group header: a 36 px icon tile (`border-line bg-surface-2`), title 15 px semibold with a mono count,
muted blurb. Table head 11.5 px muted; rows 14 px padding, `border-line`, hover `bg-surface-2/60`;
asset cell = logo 34 px + ticker (semibold) over the full name (muted). Phone: tables become cards
(`lg:hidden` list), with oracle and shadow side by side in a `bg-surface-2/60` tile.

## Tokens (app, inside `.theme-app`)

| Group      | Tokens                                                                                                                                               |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Surface    | `canvas` #070b16 (behind rail), `panel` #0a1020 (content), `surface` #0e1527 (cards; `bg-white` maps here), `surface-2` #131c31, `surface-3` #1a2440 |
| Text       | `ink` #eef2fa, `body` #aab4c8, `muted` #6f7b93, `faint` #4f5a72; `paper` #fff and `night` #0a1020 are never remapped (white buttons)                 |
| Lines      | `line` #1c2740, `line-2` #172036                                                                                                                     |
| Brand      | `primary` #8b93ff (periwinkle: focus, active, bars), `primary-2` #a3a9ff, `ice` #9ad8ff, `sky` #5cb8ff, `lilac-*` translucent periwinkle             |
| Risk       | `safe` #3ccb7f, `watch` #f5a524, `risk` #f4685c, each with a 12 % `-bg`                                                                              |
| Hero tones | desk steel blue, position slate teal, fix violet, cover indigo, lender slate, replay plum (`TONES` in `screen.tsx`)                                  |
| Radius     | cards 20 px (`app-card`), hero 24 px, panel 28 px, buttons 13 px, tabs 12 px, pills full                                                             |

`.theme-app` remaps the homepage tokens (`white`, `black`, `ink`, `body`, `line`, `primary`,
`lilac-*`, risk colours) so any component written with them renders dark inside the app. Prefer the
semantic names above in new app code. Homepage tokens (Framer template) are unchanged: `primary`
#7350ff, `ink` #0c0c0c, `off-white` #f8f8fc and so on.

## Motion

- Appear on scroll: `<Reveal delay={0|0.1|0.2|0.3}>`, opacity 0 → 1, y 40 → 0, spring 320/55, once.
- Mock scale-in: `<Reveal scale={0.9} y={0}>`. Hero mock: scroll tilt rotateX 20° → 0, spring 400/60.
- Buttons: 0.3 s tween, ease `[0.44, 0, 0.56, 1]` (`ease-template`).
- Tickers: CSS marquee (`<Ticker>`), paused on hover. All motion respects `prefers-reduced-motion`.

## Template assets

Copied from the Framer project's image CDN into `apps/web/public/framer/`:

| File             | Framer asset                                             |
| ---------------- | -------------------------------------------------------- |
| `hero-bg.png`    | framerusercontent.com/images/2bCQ1k7K3uDgLWujXUbnnkbpPs  |
| `card-bg.png`    | framerusercontent.com/images/DbHBwyRRv3T32kGBbiHXuqkLg   |
| `pricing-bg.png` | framerusercontent.com/images/wevthVkwyi6wCXWcplMkEcXxIQ  |
| `cta-bg.png`     | framerusercontent.com/images/LLbfmqYvtPdXvugAvdCJsGzrW6g |
| `sparkle.svg`    | framerusercontent.com/images/12sz7FSeP6d9K5YcLG12qYLNf0  |

Template avatars, flags, customer logos, testimonials and metrics were not copied. They were
replaced with sourced events (The Defiant, Solana Compass, RedStone) and real integrations.

## Integration logos

`apps/web/public/logos/` holds the official marks of the projects Unfreeze reads or runs on. They
appear in the homepage sources band (`SourcesBand`) and, for CoinGecko, in `<CoinGeckoAttribution />`.
They name integrations only: no customer, partner or endorsement wording next to them (CoinGecko's
attribution guide forbids it, and the other kits ask the same). Each file is the brand's own
artwork in full colour, unaltered except where noted. Solana and CoinGecko forbid recolouring.

| File            | Mark                           | Source                                                                                                                                                                     |
| --------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `coingecko.svg` | CoinGecko symbol (full colour) | Brand kit zip `CG-GT Logos/CG/CG-Symbol.svg`, linked from https://brand.coingecko.com/resources/brand-kit (usage: https://brand.coingecko.com/resources/attribution-guide) |
| `solana.svg`    | Solana gradient logomark       | https://solana.com/src/img/branding/solanaLogoMark.svg, from https://solana.com/branding                                                                                   |
| `kamino.svg`    | Kamino "K" mark                | `KaminoMark` paths in https://github.com/Kamino-Finance/kamino-blog-frontend/blob/main/src/design/BrandMarks.tsx, filled black as in that repo's `public/favicon.svg`      |
| `jupiter.svg`   | Jupiter logo, light-background | `JupiterLogo/logo-bright.svg` in https://github.com/jup-ag/docs/tree/main/static/files/brand-kit (linked from https://developers.jup.ag/docs/resources/brand-kit)          |
| `chainlink.svg` | Chainlink symbol, blue         | `Chainlink-Symbol-Blue.svg` from https://chain.link/brand-assets                                                                                                           |
| `xstocks.svg`   | xStocks symbol                 | https://xstocks.fi/favicon.svg (the gradient symbol of the xstocks.fi header logo); `viewBox` added so it scales                                                           |
| `anchor.svg`    | Anchor mark                    | Mark path from https://github.com/solana-foundation/anchor/blob/master/docs-v2/public/favicon.svg (light variant, `#4B5169`), unwrapped from the favicon generator wrapper |

Jupiter Lend and Jupiter Swap share `jupiter.svg`. Render them with `next/image` (SVGs are served
unoptimized automatically) in a fixed square slot with `object-contain`, so marks of different aspect
keep their proportions.
