export const NAV = [
  { href: "/#jobs", label: "Product" },
  { href: "/#how", label: "How it works" },
  { href: "/#evidence", label: "Evidence" },
  { href: "/#data", label: "Data" },
  { href: "/#faq", label: "FAQ" },
] as const;

export const SCREENS = [
  { href: "/app/desk", label: "Desk", blurb: "See the gap across assets" },
  { href: "/app/position", label: "Position", blurb: "Project one loan at the unfreeze" },
  { href: "/app/fix", label: "Fix", blurb: "Choose and sign the repair" },
  { href: "/app/cover", label: "Cover", blurb: "Price weekend protection" },
  { href: "/app/lender", label: "Lender", blurb: "Stress a whole market" },
  { href: "/app/replay", label: "Replay", blurb: "Prove the numbers" },
] as const;

/** App-only screens: in the app nav, not in the marketing "six screens" section. */
export const APP_EXTRA_SCREENS = [
  { href: "/app/portfolio", label: "Portfolio", blurb: "Your loans: open, fix and insure them" },
  { href: "/app/called-shot", label: "Called shot", blurb: "The reopen price, called in advance" },
  { href: "/app/alerts", label: "Alerts", blurb: "Get a Blink when it slips" },
  { href: "/app/coingecko", label: "Data sources", blurb: "How we use CoinGecko" },
] as const;
