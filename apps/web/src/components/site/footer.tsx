import Link from "next/link";
import { Button } from "@/components/ui/button";
import { CoinGeckoAttribution } from "@/components/risk/coingecko-attribution";
import { Disclaimer } from "@/components/risk/disclaimer";
import { SCREENS } from "./nav-links";

const COLS = [
  { title: "Product", links: SCREENS.map((s) => ({ href: s.href, label: s.label })) },
  {
    title: "Learn",
    links: [
      { href: "/#jobs", label: "Five jobs" },
      { href: "/#how", label: "How it works" },
      { href: "/#evidence", label: "Evidence" },
      { href: "/market", label: "Market and business" },
      { href: "/#faq", label: "FAQ" },
    ],
  },
  {
    title: "Data",
    links: [
      { href: "https://www.coingecko.com/en/api", label: "CoinGecko API" },
      { href: "https://kamino.com", label: "Kamino" },
      { href: "https://jup.ag/lend", label: "Jupiter Lend" },
      { href: "https://solana.com", label: "Solana" },
    ],
  },
];

/** Template footer: brand block + link columns with dividers, legal row. */
export function SiteFooter() {
  return (
    <footer className="bg-off-white px-5 pt-16 pb-10 md:px-[30px] md:pt-20 lg:pt-[140px]">
      <div className="mx-auto flex max-w-[1280px] flex-col gap-10">
        <div className="grid gap-10 lg:grid-cols-[1.4fr_2fr]">
          <div className="flex flex-col items-start gap-6">
            <span className="text-[30px] leading-9 font-bold tracking-title text-ink-4">
              Unfreeze
            </span>
            <p className="t-body max-w-[300px]">
              The 24/7 price layer for tokenized stocks. Built for the Long Tail hackathon.
            </p>
            <Button href="/app/desk">Launch app</Button>
          </div>
          <div className="grid grid-cols-2 gap-8 md:grid-cols-3">
            {COLS.map((c) => (
              <div key={c.title} className="flex flex-col gap-5 md:border-l md:border-line md:pl-6">
                <span className="text-[20px] font-medium text-ink">{c.title}</span>
                <ul className="flex flex-col gap-4">
                  {c.links.map((l) => (
                    <li key={l.label}>
                      {l.href.startsWith("http") ? (
                        <a
                          href={l.href}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[17px] text-body transition-colors hover:text-primary"
                        >
                          {l.label}
                        </a>
                      ) : (
                        <Link
                          href={l.href}
                          className="text-[17px] text-body transition-colors hover:text-primary"
                        >
                          {l.label}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-4 border-t border-line pt-8 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-col gap-2">
            <Disclaimer />
            <CoinGeckoAttribution />
          </div>
          <span className="text-[15px] text-body">© 2026 Unfreeze</span>
        </div>
      </div>
    </footer>
  );
}
