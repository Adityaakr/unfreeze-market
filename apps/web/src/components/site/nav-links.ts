export const NAV = [
  { href: "/#jobs", label: "Product" },
  { href: "/#how", label: "How it works" },
  { href: "/#evidence", label: "Evidence" },
  { href: "/#data", label: "Data" },
  { href: "/market", label: "Market" },
  { href: "/#faq", label: "FAQ" },
] as const;

export const SCREENS = [
  { href: "/app/desk", label: "Markets", slug: "markets", blurb: "See the gap across assets" },
  {
    href: "/app/portfolio",
    label: "Portfolio",
    slug: "portfolio",
    blurb: "Open, watch and fix your loans",
  },
  { href: "/app/cover", label: "Cover", slug: "cover", blurb: "Price weekend protection" },
  {
    href: "/app/called-shot",
    label: "Called shot",
    slug: "called-shot",
    blurb: "The reopen price, called in advance",
  },
  { href: "/app/replay", label: "Replay", slug: "replay", blurb: "Past weekends, hour by hour" },
] as const;
