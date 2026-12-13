# Design system (apps/web)

How to build an Unfreeze screen. The look is recreated from the Framer template (project
`Pdhek9EbYi3HZ8xetxCi`, read-only) with Unfreeze content. Text is Satoshi, numbers are JetBrains Mono.

## Where things live

| Path                                            | What                                                                                                                      |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `src/app/globals.css`                           | Every token (`@theme`): colours, fonts, radii, shadows, breakpoints, type classes                                         |
| `src/app/fonts.ts`                              | Satoshi (local woff2, Fontshare free licence) and JetBrains Mono (next/font)                                              |
| `src/app/app/layout.tsx`                        | App shell: sidebar (lg+) / tab bar (below lg), freeze pill, footer line + attribution                                     |
| `src/app/app/<screen>/page.tsx`                 | One route per screen: desk, position, fix, cover, lender, replay                                                          |
| `src/components/app/screen.tsx`                 | `ScreenHeader`, `ScreenPanel`, `ScreenPlaceholder`                                                                        |
| `src/components/risk/`                          | `PricePair`, `RiskBadge`, `NumberDrawer`, `CoinGeckoAttribution`, `Disclaimer`                                            |
| `src/components/ui/`                            | `Button`, `Card`/`Panel`, `Reveal`, `Section`, `SectionTag`, `Ticker`, `FreezeStatus`, `CountUp`, `ScaledFrame`, `useNow` |
| `src/lib/`                                      | `format.ts` (fmtUsd, fmtPct, fmtNum, fmtTimeUtc, DASH), `provenance.ts`, `weekend.ts`, `motion.ts`, `cn.ts`               |
| `src/components/site/`, `src/components/mocks/` | Marketing homepage only. Do not import mocks into `/app` screens.                                                         |

## Rules

1. **Two prices, always together.** Use `<PricePair>`: oracle (frozen) left, shadow right, same unit
   (USD per share). Pass `band` and `grade`; grade C renders grey automatically.
2. **Risk colours only through `<RiskBadge>`.** `safe` / `watch` / `at-risk` (`text-safe`, `bg-risk-bg`,
   etc.) appear nowhere else. Use `healthLevel(h)` to map a health factor (<1 at-risk, <1.15 watch).
   Low-confidence inputs: `<RiskBadge muted>`. Charts and bars use `primary`, `lilac-*`, `sky`.
3. **Every number opens a drawer.** Wrap figures in `<NumberDrawer provenance={...}>`. A `Provenance`
   is `{ label, formula, inputs: [{name, value, note?}], sources: string[], asOf?, note? }`. `sources`
   names the endpoint, e.g. `CoinGecko /onchain/networks/solana/pools/{pool}/ohlcv` or
   `Kamino klend reserve <pubkey>`. The engine should return this alongside each figure.
4. **Numbers in mono.** Add `t-num` (JetBrains Mono, tabular) to every figure. Missing values render
   `DASH` ("—") via the `fmt*` helpers; never `NaN`, `0` or a guess.
5. **Attribution and disclaimer.** The app layout already renders "Measures risk, not financial advice"
   and "Data by CoinGecko API". If a screen or card is shown on its own (embed, OG image, Blink),
   add `<CoinGeckoAttribution />` next to the CoinGecko-derived data. Scores, grades and labels are
   ours, never presented as CoinGecko fields.
6. **No fake data in `/app`.** Placeholders describe what will be there. Sample numbers live only
   in marketing mocks, which carry a "Sample data" label.
7. **Times** are shown in ET for checkpoints (T1 Sun 20:00 ET, T2 Mon 09:30 ET) and UTC for
   timestamps (`fmtTimeUtc`). `lib/weekend.ts` is a UI-side clock that ignores holidays; the engine's
   calendar is authoritative for anything that drives a decision.

## Adding a screen

```tsx
// src/app/app/position/page.tsx
import type { Metadata } from "next";
import { ScreenHeader, ScreenPanel } from "@/components/app/screen";
import { PricePair, RiskBadge, NumberDrawer, healthLevel } from "@/components/risk";
import { fmtNum } from "@/lib/format";

export const metadata: Metadata = { title: "Position" };

export default async function Page() {
  const p = await getPosition(); // from packages/engine + packages/lending
  const level = healthLevel(p.healthAtShadow);
  return (
    <>
      <ScreenHeader title="Position" lead="..." />
      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <ScreenPanel title="NVDAx" aside={level && <RiskBadge level={level} />}>
          <PricePair
            oracle={p.oracle}
            shadow={p.shadow}
            band={p.band}
            grade={p.grade}
            oracleUpdatedAt={p.oracleUpdatedAt}
            oracleProvenance={p.prov.oracle}
            shadowProvenance={p.prov.shadow}
          />
        </ScreenPanel>
        <ScreenPanel title="Health at shadow">
          <NumberDrawer provenance={p.prov.health} className="t-num text-[28px] text-ink">
            {fmtNum(p.healthAtShadow, 2)}
          </NumberDrawer>
        </ScreenPanel>
      </div>
    </>
  );
}
```

Client interactivity (wallet, sliders) goes in a `"use client"` component next to the page. Keep
CoinGecko calls on the server (the key never reaches the browser).

## Tokens

| Group       | Tokens                                                                                                      |
| ----------- | ----------------------------------------------------------------------------------------------------------- |
| Surface     | `white`, `off-white` #f8f8fc (app background), `soft`, `soft-2`, `lilac-3`                                  |
| Text        | `ink` #0c0c0c, `body` #3d3d3d, `muted` #818898                                                              |
| Lines       | `line` #e7e4e3, `line-2` #dfe1e7                                                                            |
| Brand       | `primary` #7350ff (buttons, active nav, bars), `primary-2`, `lilac`, `lilac-2`, `sky`                       |
| Risk        | `safe` #12b76a, `watch` #f79009, `risk` #f04438, each with `-bg` (RiskBadge only); `grey-value` for grade C |
| Radius      | `rounded-tag` 12, `rounded-btn` 16, `rounded-card` 16, `rounded-panel` 24, `rounded-pill`                   |
| Shadow      | `shadow-tag`, `shadow-float`, `shadow-panel`                                                                |
| Type        | `t-h1` 38/50/64px, `t-h2`, `t-h3`, `t-h4`, `t-body`, `t-body-lg`, `t-small`, `t-num`                        |
| Breakpoints | phone < 768 (`md`), tablet 768–1199, desktop ≥ 1200 (`lg`)                                                  |

## Motion (from the template)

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
