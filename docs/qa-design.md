# Design QA, 13 Dec 2026

A frontend check of the live site (https://unfreeze-market.vercel.app) and a local production build
against two references. The first is the Framer template the homepage is built from (project
`Pdhek9EbYi3HZ8xetxCi`, read only). The second is the owner's bar for the redesigned app: a clean
token explorer with little text and no "demo", "replica" or "devnet" wording. The rules in
[design-system.md](design-system.md) were checked on every screen.

## Method

- Playwright at three widths: desktop 1440, tablet 810 and phone 390. Each route got a full-page
  screenshot, and the page was scanned for:
  - horizontal overflow;
  - buttons and links with no accessible name, and images with no `alt`;
  - visible banned words (demo, replica, devnet);
  - the not-financial-advice line and "Data by CoinGecko API";
  - console errors.
- The homepage was placed side by side with the template's desktop (1200) and phone (390)
  breakpoints, both exported from the Framer project.
- The owner's reference screenshots for the token-explorer bar are in
  `firstmate/data/uf-redesign2/refs/`.

Screenshots sit outside the repository, under `firstmate/data/uf-qa-design/`:

| Folder    | What                                                                     |
| --------- | ------------------------------------------------------------------------ |
| `before/` | every route before the fixes, three widths                               |
| `live/`   | production before the fixes                                              |
| `after/`  | first round of fixes: `/`, Markets, asset, Market data, Cover, Portfolio |
| `after2/` | second round: homepage with real captures, Portfolio, Market data        |
| `framer/` | the template at its desktop and phone breakpoints                        |
| `crops/`  | template against homepage, side by side, desktop                         |

## Results that already passed

- No horizontal overflow on any route at any of the three widths.
- The not-financial-advice line and the CoinGecko attribution are on every screen.
- Prices use the monospace `t-num` face and text uses Instrument Sans. The oracle and shadow prices are
  shown as a pair, and risk colours appear only through `RiskBadge`.
- The homepage keeps the template's section rhythm:
  - hero with tilted product frame;
  - logo strip;
  - feature cards;
  - tabbed steps;
  - metrics row;
  - three priced cards with a toggle;
  - dataset tiles;
  - quotes;
  - FAQ;
  - blog cards;
  - CTA;
  - footer.
- Each section uses the template's spacing, type scale, lilac gradients and spring reveal.
- No console errors other than development-only font preload warnings.

## Fixed

| Where                      | Before                                                                                                     | After                                                                                                                          | Commit    |
| -------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | --------- |
| Homepage, Cover            | "devnet" and "demo" in steps, jobs, data sources, FAQ, cover mock chip and the Cover trust box             | plain wording. The trust box is "How settlement works" and still says the program runs on Solana's test network with test USDC | `dde25a5` |
| Asset page `/app/desk/X`   | Lending markets sat in the right column under Sources, leaving about 360 px of empty space under the chart | chart and lending markets stack on the left, Sources on the right. The oracle price sits in the hero beside the shadow price   | `939596a` |
| Market data `/app/asset/X` | perps and pools tables side by side at 1440, hiding the "Last trade" column. An issuer marketing paragraph | tables stack until 2xl. The blurb is gone and the panel title is "Oracle and shadow"                                           | `6819da0` |
| Topbar, phone              | icon-only Connect button had no accessible name                                                            | `aria-label="Connect wallet"` and `aria-expanded`                                                                              | `ecf98d0` |
| Markets, phone card        | "— loans" when the count is missing                                                                        | a plain dash                                                                                                                   | `ecf98d0` |
| Homepage hero              | a hand-drawn mock of the old Desk screen (old labels, sample numbers)                                      | a capture of the live Markets screen                                                                                           | `c223880` |
| Homepage "The app"         | six cards for the old screens (Desk, Position, Fix, Lender) with placeholder bars                          | five cards with real captures of Markets, Portfolio, Cover, Called shot and Replay, matching the sidebar. The footer follows   | `c223880` |
| Homepage CTAs              | "Launch the desk"                                                                                          | "Launch app", the same as the nav button                                                                                       | `c223880` |
| Market data hero           | token logo on the far right, after the buttons                                                             | logo left of the symbol, as on the asset page                                                                                  | `0dd4626` |
| Portfolio                  | step 1 card stretched to step 2's height. Market selects in monospace. Target health value on its own line | cards keep their own height, selects use Satoshi, and the value sits on the label row                                          | `0dd4626` |

The homepage captures are files in `apps/web/public/screens/`, recorded from production on
13 Dec 2026. Retake them when a screen changes; the recipe is in the decision log.

## Found, not changed

- **The e2e suites had duplicate test-ids.** Next 16 keeps the previous route mounted (hidden)
  after a client navigation. Playwright then found two elements and failed in strict mode on
  `cover-premium`, `desk-filter`, `wallet-input` and `sources-table`. A fresh page load has
  exactly one of each, so users never saw it. Another worker fixed the locators in `bf586b1`.
- **"Chain oracle read failed" banner.** It appeared on production Markets during this pass, on
  three loads in a row, and the Jupiter Lend count fell to 0 while it showed. The page falls back
  to the recorder's last oracle and says so. The cause is RPC rate limiting. A dedicated
  `SOLANA_RPC_URL` on Vercel would remove it.
- **GLXY showed a fake -55% gap at grade A locally.** The cause was a stale Kamino reserve cache.
  It was fixed upstream in `fffb33a`, which reads Scope and guards idle oracles.
- **Called shot shows the viewer's local time with ET under it.** This is deliberate, so it was
  kept.
- **Replay is the most text-heavy screen.** It is intentional: it is the proof page. Its source
  paths stay inside the collapsed "Method and sources" section.
