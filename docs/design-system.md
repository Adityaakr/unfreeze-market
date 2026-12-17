# Design system (apps/web)

How to build an Unfreeze screen. The app and the homepage are one product with one look, taken
from the Framer template (project `Pdhek9EbYi3HZ8xetxCi`, read-only): white surfaces with the warm
hairline `#e7e4e3`, Color 01 `#7350ff`, lilac tints, the lavender stripe field, Instrument Sans for text and
Geist Mono for every number.

- **Homepage (`/`):** the marketing page recreated from the template.
- **App (`/app/*`):** the same tokens on an off-white canvas (`#f8f8fc`, the template's tinted
  section colour). A floating white sidebar (lg+) or bottom tab bar with five destinations and no
  group headings, a top bar with ⌘K search, and per screen a calm header: a large title and one
  short line, no banner. Explanations live in labels, numbers, tooltips and drawers, not
  paragraphs. Cards are white with the hairline border; tables, tabs, pills and buttons follow the
  template's buttons and section tags.
  There is no dark mode, because the homepage has none.

## Where things live

| Path                                             | What                                                                                                                                                                                                                                                               |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/app/globals.css`                            | Every token (`@theme`), `.theme-app` (lilac tints, font features), type classes (`t-num`, `t-eyebrow`, `t-section`), `app-card`, `app-card-hover`, `skeleton`, `screen-in`                                                                                         |
| `src/app/fonts.ts`                               | Instrument Sans + Geist Mono (both variable, OFL, self-hosted by next/font), for the homepage and the app                                                                                                                                                          |
| `src/app/app/layout.tsx`                         | App shell: `.theme-app` root, `<Rail>` sidebar (lg+), `<TopBar>`, main column, footer (disclaimer + attribution), `<TabBar>` (below lg); `template.tsx` fades each screen in; `loading.tsx` is the skeleton                                                        |
| `src/components/app/app-nav.tsx`                 | The app's information architecture: `NAV_MAIN` (Markets, Portfolio, Cover, Called shot, Replay; Lender risk sits inside Markets) and `NAV_UTIL` (Alerts, Data sources), each with icon and the routes it owns (`also`); `Rail`, `TabBar`, `APP_SCREENS`, `iconFor` |
| `src/components/app/top-bar.tsx`                 | Search trigger, `FreezeStatus tone="app"` (sm+), the wallet: Connect, or once connected the wallet menu (Portfolio, Get test funds, explorer, Disconnect, a quiet "Solana devnet" label). No network switch                                                        |
| `src/components/app/command-palette.tsx`         | ⌘K / Ctrl+K / `/` palette: screens, the 13 assets (with logos), real wallets; a pasted address opens Position                                                                                                                                                      |
| `src/components/app/screen.tsx`                  | `Hero`, `ScreenHeader` (renders `Hero`), `SectionHead`, `ScreenPanel`, `ScreenPlaceholder`                                                                                                                                                                         |
| `src/components/app/hero-art.tsx`                | Line-art per screen: `desk` (crystal in orbits), `position` (gauge + ladder), `fix` (thawing cube), `cover` (shield arcs), `lender` (vault rings), `replay` (rewinding clock)                                                                                      |
| `src/components/ui/`                             | `Icon` (app icon set), `AppButton` + `button-styles.ts` (`APP_BUTTON`), `Pill`, `TabPills`, `Sparkline`/`Change`, `FreezeStatus`, `useNow`; homepage: `Button`, `Card`, `Reveal`…                                                                                  |
| `src/components/tokens/token-logo.tsx`           | `TokenLogo` (TSLAx, USDC), `AssetLogo` (NVDA), `ProtocolLogo` (kamino, jupiter), `LogoStack`                                                                                                                                                                       |
| `src/lib/logos.ts` + `src/data/token-logos.json` | CoinGecko image per asset / token (`pnpm logos`, needs `COINGECKO_API_KEY`)                                                                                                                                                                                        |
| `src/components/risk/`                           | `PricePair`, `RiskBadge`, `HealthScale`, `NumberDrawer`, `CoinGeckoAttribution`, `Disclaimer`                                                                                                                                                                      |
| `src/components/site/logo.tsx`                   | `LogoMark`, `Logo` (mark + wordmark); `public/favicon.svg`, `public/og.png` (social card, set in `src/app/layout.tsx`)                                                                                                                                             |
| `src/lib/`                                       | `format.ts` (fmtUsd, fmtCompactUsd, fmtPct, fmtNum, fmtTimeUtc, DASH), `provenance.ts`, `weekend.ts`, `motion.ts`, `cn.ts`                                                                                                                                         |
| `src/components/site/`, `src/components/mocks/`  | Homepage only. Do not import mocks into `/app` screens.                                                                                                                                                                                                            |

## Brand

The mark is a 2x2 grid: three deep-indigo (`#1b1446`) quarter-discs, each anchored to its outer
corner (the frozen markets), and one purple-to-blue circle (`#8f72ff → #3d7bff`) in the fourth cell
(the price that keeps trading); the gaps between them form a four-pointed star. On dark backgrounds
the quarters turn white (`public/favicon.svg` does this with `prefers-color-scheme`). The circle's
gradient is CSS (not an SVG gradient id) so several marks on one page never break each other.
Wordmark: "Unfreeze" in Instrument Sans semibold, `tracking-heading` (−0.015em). It reads at 16 px (favicon).

## Rules

1. **Two prices, always together.** Oracle (frozen) and shadow, same unit (USD per share). Use
   `<PricePair>` in cards; in tables, oracle and shadow are adjacent columns with the band under the
   shadow. Grade C renders grey.
2. **Risk colours only for risk.** `safe` / `watch` / `at-risk` appear only through `<RiskBadge>` (and
   the `watch` tone on a count of loans slipping), plus `<HealthScale>` beside it in the same file,
   whose three bands are exactly those levels. Use `healthLevel(h)` (<1 at-risk, <1.15 watch).
   Low confidence: `<RiskBadge muted>`. Price change is ice (up) or muted (down), never green/red.
   Charts and bars use `primary`, `ice`, `sky`.
3. **No dots.** Status pills and badges carry no leading dot: status is text + tint (`Pill`,
   `RiskBadge`, `ModeChip`). Legends use short bar swatches. The freeze chip uses an icon. Live
   badges are lilac (`LiveBadge`), never green.
4. **Every number opens a drawer.** Wrap figures in `<NumberDrawer provenance={...}>`. A `Provenance`
   is `{ label, formula, inputs: [{name, value, note?}], sources: string[], asOf?, note? }`. `sources`
   names the endpoint, e.g. `CoinGecko /onchain/networks/solana/pools/{pool}/ohlcv` or
   `Kamino klend reserve <pubkey>`.
5. **Numbers in mono, right-aligned in tables.** Add `t-num` (Geist Mono, tabular) to every figure.
   Missing values render `DASH` ("—"); never `NaN`, `0` or a guess. Compact dollars use
   `fmtCompactUsd` (hand-rolled so server and browser agree; `Intl` compact differs and breaks
   hydration).
6. **Logos from CoinGecko.** Assets and tokens render with `AssetLogo` / `TokenLogo` (CoinGecko image
   fields via `token-logos.json`, rendered with `next/image` unoptimized, so the browser loads them from CoinGecko's CDN and the server does no image work; monogram fallback). Protocols use the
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
  title="Cover"                       // h1; tests find screens by this name
  headline="One short line."          // the only line under the title; no paragraphs
  aside={<ModeToggle mode={mode} />}  // right; renders only for a recorded snapshot
  actions={<AppButton variant="light">Primary action</AppButton>}
>
  {/* optional: content under the header (a form) */}
</Hero>
<section>
  <SectionHead title="Explore assets" description="Muted one-liner." aside={<CoinGeckoAttribution />} />
  <TabPills items={[{ key: "overview", label: "Overview", icon: "grid", count: 13 }]} value={tab} onChange={setTab} />
  <div className="app-card overflow-hidden">{/* group header (icon tile + title + count), then table */}</div>
</section>
```

Older screens that call `<ScreenHeader title lead actions />` get the hero automatically (lead becomes
the subline, actions go top right).

Group header: a 36 px icon tile (`border-line bg-surface-2`), title 15 px with a mono count, muted
blurb. Table head 11.5 px muted; rows 14 px padding, `border-line`, hover `bg-surface-2/60`; asset
cell = logo 34 px + ticker over the full name (muted). Phone: tables become cards (`lg:hidden`
list), with oracle and shadow side by side in a `bg-surface-2/60` tile.

## Tokens (app)

| Group   | Tokens                                                                                                                                          |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Surface | `canvas` #f8f8fc (page), `surface` / `panel` #fff (cards), `surface-2` #f7f7fb (inputs, inner tiles, hover rows), `surface-3` #efecfb (pressed) |
| Text    | `ink` #0c0c0c, `body` #3d3d3d, `muted` #818898, `faint` #aeb3c0; `paper` #fff, `night` #0c0c0c                                                  |
| Lines   | `line` #e7e4e3 (the template's warm hairline), `line-2` #dfe1e7                                                                                 |
| Brand   | `primary` #7350ff (Color 01), `primary-2` #6e3ff3, `lilac` #ddc9ff, `lilac-2` #e6deff and `lilac-3` #f4f1ff in the app, `ice` #4d7dff, `sky`    |
| Risk    | `safe` #12b76a, `watch` #f79009, `risk` #f04438, each with a light `-bg` (template values)                                                      |
| Shadow  | `shadow-card` (floating), `shadow-card-hover` (lift on hover), `shadow-btn` (primary button), `shadow-tag`                                      |
| Radius  | cards 20 px (`app-card`), hero 24 px, buttons 14 px (16 px large), tabs 12 px, pills full                                                       |

Buttons (`APP_BUTTON`): `primary` is Color 01 with the template's 1.5 px dark hairline and turns ink on
hover; `light` is white and turns Color 01 on hover; `ghost` and `outline` for quiet actions. All press
to `scale(0.97)` and focus with a neutral ink outline. Cards carry one depth cue, the border; a shadow
appears only on things that float (palette, drawers, menus) or lift on hover (`app-card-hover`).

## Type

One sans and one mono, named only in `@theme` (`--font-sans`, `--font-mono`); `fonts.ts` loads them.

- **Instrument Sans** (variable, wght 400–700) for headings, UI and body. Weights in use: 400 body,
  500 headings and labels, 600 emphasis, 700 wordmark and bold figures. Every weight is real (the
  variable font covers them) and `html` sets `font-synthesis: none`, so nothing is faked.
- **Geist Mono** (variable) for every number through `t-num` (tabular figures).
- Both load with `display: swap` and next/font's metric-matched fallback (`size-adjust` and
  ascent/descent overrides on Arial), so the swap does not move the layout; the Latin subset is
  preloaded.
- **Scale:** `t-h1` … `t-h4b`, `t-body`, `t-body-lg`, `t-small`, `t-section`, `t-eyebrow` in
  `globals.css`. Line height is unitless and tightens with size: 1.08–1.1 for display (48 px+),
  1.15–1.2 for titles, 1.25–1.3 for 20–32 px headings, 1.5–1.55 for body. Headings balance
  (`text-balance`), body copy uses `text-pretty`.
- **Tracking tokens:** `tracking-display` −0.035em (48 px+), `tracking-title` −0.025em (28–44 px),
  `tracking-heading` −0.015em (19–26 px, wordmark), `tracking-num` −0.01em (large mono figures),
  `tracking-label` 0.06em (11 px uppercase eyebrows). Text at 18 px and below gets no tracking. Use
  the tokens, not raw `tracking-[…]` values.

## Motion

- Appear on scroll: `<Reveal delay={0|0.1|0.2|0.3}>`, opacity 0 → 1, y 40 → 0, spring 320/55, once.
- Mock scale-in: `<Reveal scale={0.9} y={0}>`. Hero mock: scroll tilt rotateX 20° → 0, spring 400/60.
- Buttons: 0.3 s tween, ease `[0.44, 0, 0.56, 1]` (`ease-template`) on the homepage; app buttons
  0.2 s ease-out with a 0.97 press.
- App screens: `template.tsx` fades each screen up 8 px in 0.45 s on navigation (no fill-mode, so
  fixed drawers inside are never trapped by a transform); `loading.tsx` shows a shimmer skeleton
  sized like the screen. The ⌘K palette appears in 0.12 s because it is opened from the keyboard.
- `html` gets `scroll-padding` so scrolled-to content clears the sticky top bar and the phone tab bar.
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

The same folder holds the site icons of the publishers cited in the homepage evidence cards
(`PublisherLogo`, a 60px circle; initials if the image fails). They name the source of a report only.

| File                 | Source                                                                          |
| -------------------- | ------------------------------------------------------------------------------- |
| `the-defiant.png`    | https://thedefiant.io/favicon.ico, scaled to 180px                              |
| `solana-compass.svg` | https://solanacompass.com/favicon.svg                                           |
| `redstone.png`       | https://www.redstone.finance/images/android-chrome-512x512.png, scaled to 180px |

Jupiter Lend and Jupiter Swap share `jupiter.svg`. Render them with `next/image` (SVGs are served
unoptimized automatically) in a fixed square slot with `object-contain`, so marks of different aspect
keep their proportions.
