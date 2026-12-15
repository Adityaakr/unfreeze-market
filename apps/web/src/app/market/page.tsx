import type { Metadata } from "next";
import { LoanBook } from "@/components/market/loan-book";
import { Ring, Stat } from "@/components/market/parts";
import { CoinGeckoAttribution } from "@/components/risk/coingecko-attribution";
import { NumberDrawer } from "@/components/risk/number-drawer";
import { SiteFooter } from "@/components/site/footer";
import { SiteHeader } from "@/components/site/header";
import { Button } from "@/components/ui/button";
import { Reveal } from "@/components/ui/reveal";
import { Section, SectionHeader } from "@/components/ui/section";
import { SectionTag } from "@/components/ui/section-tag";
import { fmtCompactUsd } from "@/lib/format";
import {
  assumptions,
  cited,
  citedProv,
  estimates,
  fmtBig,
  MARKET,
  measured,
  prov,
} from "@/lib/market";
import { RECORD, recordProv } from "@/lib/perp-record";

const mispriced = recordProv(RECORD.preopen, "Our price against Friday’s, every past weekend");

export const metadata: Metadata = {
  title: "Market and business",
  description:
    "How big the market for a weekend stock price is across every chain, who pays for it, and what it costs to run. Every figure has a source and a date.",
};

const { loans, rwa, spend, venues } = measured;
const policy = estimates.unit.coverPolicy;
const usd = (v: number) => `$${v.toLocaleString("en-US")}`;
const solanaShare = Math.round((loans.solanaDebtUsd / loans.debtUsd) * 100);
const measuredOn = new Date(MARKET.meta.generatedAt).toLocaleDateString("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

const PRODUCTS = [
  {
    name: "Price API",
    price: `${usd(assumptions.priceApiMonthlyUsd)} a month`,
    buyer: "Perp venues, exchanges that take stocks as margin, wallets and data sites",
    why: "They hold or show stock positions all weekend and need a price with an error record they can check.",
    anchor: `Half of Pyth Pro’s US equities plan (${usd(cited.pythPlan.value)} a month).`,
  },
  {
    name: "Lender risk desk",
    price: `From ${usd(assumptions.riskDeskMinMonthlyUsd)} a month`,
    buyer: "Lending protocols and the curators who set their limits",
    why: "It shows which loans break at the weekend price, before the reopen. At scale it costs 5 bps a year of the stock-backed debt watched.",
    anchor: "Compound’s risk manager proposed $450,000 a year. Aave’s asked for 3M GHO.",
  },
  {
    name: "Weekend cover",
    price: "20% of each premium",
    buyer: "Borrowers who want to hold through a weekend, and the lenders behind them",
    why: "It pays out when a stock reopens below a set level. Underwriters keep the other 80%.",
    anchor: `Covering $10,000 of NVDA costs $${policy.premiumUsd.toFixed(2)} for one weekend.`,
  },
];

const COMPS: { who: string; what: string; pays: string; href: string }[] = [
  {
    who: "Chainlink",
    what: "Oracle fees, last 12 months",
    pays: fmtCompactUsd(spend.chainlink1yUsd),
    href: "https://defillama.com/protocol/chainlink",
  },
  {
    who: "Pyth Pro",
    what: "Paid price data, latest month",
    pays: fmtCompactUsd(spend.pythProLatestMonthUsd),
    href: "https://defillama.com/protocol/pyth-pro",
  },
  {
    who: "Chaos Labs",
    what: "Risk work for Aave, Jul 2025 to Jul 2026",
    pays: "$3M a year",
    href: cited.chaosLabs.url,
  },
  {
    who: "LlamaRisk",
    what: "Risk work for Aave, final ask May 2026",
    pays: "3M GHO a year",
    href: cited.llamaRisk.url,
  },
  {
    who: "Gauntlet",
    what: "Risk work for Compound, proposed Oct 2026",
    pays: "$450K a year",
    href: cited.gauntlet.url,
  },
  {
    who: "Nexus Mutual",
    what: "On-chain cover fees, last 12 months",
    pays: fmtCompactUsd(spend.nexusMutual1yUsd),
    href: "https://defillama.com/protocol/nexus-mutual",
  },
];

const PATH = [
  {
    step: "Now",
    title: "Free and scored in public",
    text: "The price, its sources and its misses are open to anyone. Each weekend adds a scored call to the record.",
  },
  {
    step: "Next",
    title: "One lender pilot",
    text: "Run the risk desk free for one curator or protocol through four weekends. We start with the teams behind the largest books in the table above.",
  },
  {
    step: "Then",
    title: "Charge for the feed",
    text: `Signed prices, history and uptime terms for venues. ${venues.perpVenues} perp venues already quote the stocks we cover.`,
  },
  {
    step: "Later",
    title: "Cover with real capital",
    text: "Audit the program, bring outside underwriters, and move it from devnet to mainnet.",
  },
];

export default function MarketPage() {
  return (
    <>
      <SiteHeader />
      <main>
        <section className="relative overflow-clip bg-off-white px-5 pt-32 pb-16 md:px-[30px] md:pt-44 md:pb-24">
          <div className="mx-auto flex max-w-[1280px] flex-col gap-14">
            <div className="flex max-w-[820px] flex-col items-start gap-6">
              <SectionTag>Market and business</SectionTag>
              <h1 className="t-h2 text-balance">
                Stocks now trade all weekend. Many loans against them still use Friday’s price.
              </h1>
              <p className="t-body max-w-[640px] text-pretty">
                We measured the market on every chain we could read, not only Solana. Select any
                number to see its formula, source and date.
              </p>
            </div>
            <div className="grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
              <Stat
                value={fmtBig(cited.marginDebt.value)}
                label="borrowed against stocks in US margin accounts"
                note="FINRA, Nov 2026"
                provenance={citedProv(
                  "marginDebt",
                  "US margin debt",
                  fmtBig(cited.marginDebt.value),
                )}
              />
              <Stat
                value={fmtBig(cited.stockPerpVolumeNov.value)}
                label="of stock perps traded in November"
                note={`${fmtBig(cited.weekendPerpVolumeNov.value)} of stock, commodity and index perps traded at weekends`}
                provenance={citedProv(
                  "stockPerpVolumeNov",
                  "Stock perp volume, Nov 2026",
                  fmtBig(cited.stockPerpVolumeNov.value),
                )}
              />
              <Stat
                value={fmtBig(rwa.valueUsd)}
                label="of tokenized stocks on chain"
                note={`${(rwa.valueUsd / cited.tokenizedStocksJan.value).toFixed(1)}× January’s $678M, down ${Math.abs(rwa.change30d).toFixed(0)}% in the last 30 days`}
                provenance={prov.tokenized}
              />
              <Stat
                value={fmtCompactUsd(loans.debtUsd)}
                label="borrowed against them on chain"
                note={`${loans.protocols} lenders on ${loans.chains} chains, measured ${measuredOn}`}
                provenance={prov.debt}
              />
            </div>
          </div>
        </section>

        <Section id="loans">
          <div className="grid items-start gap-10 lg:grid-cols-[1fr_1.5fr] lg:gap-16">
            <Reveal className="flex flex-col items-start gap-6">
              <SectionTag>Loans on every chain</SectionTag>
              <h2 className="t-h3 text-balance">Stock loans now run on {loans.chains} chains</h2>
              <p className="t-body text-pretty">
                Solana holds {solanaShare}% of stock-backed debt. The rest is newer: Aave opened
                stock loans on Base on 25 September and Morpho opened on X Layer on 18 November.
              </p>
              <p className="t-body text-pretty">
                On-chain loans are still small next to the {fmtBig(cited.marginDebt.value)} in US
                margin accounts. That gap is the opportunity, and it is also the risk: the market
                may take years to move.
              </p>
            </Reveal>
            <Reveal delay={0.1} className="flex min-w-0 flex-col gap-3">
              <LoanBook />
              <p className="text-[13px] leading-5 text-muted">
                Measured {measuredOn} from Unfreeze’s recorder and the Aave and Morpho APIs, matched
                by token address. X Layer launched with borrowing incentives. Loans inside exchanges
                are not public and are not counted.
              </p>
              <CoinGeckoAttribution />
            </Reveal>
          </div>
        </Section>

        <Section id="size" tinted>
          <div className="flex flex-col gap-10 md:gap-[60px]">
            <SectionHeader
              tag="Market size"
              title="Three sizes, from budget to target"
              lead="All three are yearly spending, so they can be compared with each other."
            />
            <div className="grid gap-6 lg:grid-cols-3" data-testid="rings">
              <Reveal>
                <Ring
                  tag="Total market (TAM)"
                  value={fmtBig(cited.marketDataSpend.value)}
                  title="Spent on financial market data worldwide"
                  provenance={citedProv(
                    "marketDataSpend",
                    "Global market data spend, 2025",
                    fmtBig(cited.marketDataSpend.value),
                  )}
                >
                  A price for hours when the exchange is shut is a new line in this budget. Most of
                  it is for data we do not sell.
                </Ring>
              </Reveal>
              <Reveal delay={0.1}>
                <Ring
                  tag="Market we can serve (SAM)"
                  value={fmtCompactUsd(spend.total1yUsd)}
                  title="Already paid on chain for prices, risk work and cover"
                  provenance={prov.spend}
                >
                  Measured over the last 12 months. Pyth Pro’s paid data reached{" "}
                  {fmtCompactUsd(spend.pythProLatestMonthUsd)} in its latest month, 15 months after
                  launch.
                </Ring>
              </Reveal>
              <Reveal delay={0.2}>
                <Ring
                  tag="Our target (SOM), year three"
                  value={fmtCompactUsd(estimates.year3.totalUsd)}
                  title={`${assumptions.year3PriceApiAccounts} price customers, ${assumptions.year3RiskDeskAccounts} lenders and early cover`}
                  provenance={prov.year3}
                >
                  Our estimate, built from the price list below. It assumes stock collateral on
                  chain grows tenfold in three years.
                </Ring>
              </Reveal>
            </div>
            <Reveal className="grid gap-6 rounded-card border border-line bg-white p-6 md:grid-cols-[auto_1fr] md:items-center md:gap-12 md:p-10">
              <NumberDrawer
                provenance={prov.scenario}
                className="t-num text-left text-[40px] leading-none tracking-num text-ink md:text-[52px]"
              >
                {fmtCompactUsd(estimates.scenario2030.totalUsd)}
                <span className="text-[18px] text-muted"> a year</span>
              </NumberDrawer>
              <div className="flex flex-col gap-2">
                <h3 className="text-[20px] leading-7 font-semibold tracking-heading text-ink">
                  The whole pool in 2030, at our prices
                </h3>
                <p className="text-[15px] leading-6 text-body text-pretty">
                  Citi’s base case puts {fmtBig(cited.citiEquities2030.value)} of US stocks on chain
                  by 2030. If people borrow against them as much as they do in margin accounts
                  today, that is {fmtBig(estimates.scenario2030.stockBackedDebtUsd)} of loans. This
                  is a scenario, not a forecast.
                </p>
              </div>
            </Reveal>
          </div>
        </Section>

        <Section id="business">
          <div className="flex flex-col gap-10 md:gap-[60px]">
            <SectionHeader
              tag="Business model"
              title="One price, sold three ways"
              lead="These are planned prices. Everything in the app is free today."
            />
            <div className="grid gap-6 lg:grid-cols-3" data-testid="products">
              {PRODUCTS.map((p, i) => (
                <Reveal
                  key={p.name}
                  delay={i * 0.1}
                  className="flex flex-col gap-5 rounded-card border border-line p-6 md:p-8"
                >
                  <div className="flex flex-col gap-1.5">
                    <h3 className="text-[20px] leading-7 font-semibold tracking-heading text-ink">
                      {p.name}
                    </h3>
                    <span className="t-num text-[17px] text-primary">{p.price}</span>
                  </div>
                  <dl className="flex flex-col gap-4 text-[15px] leading-6">
                    <div>
                      <dt className="text-[13px] text-muted">Who pays</dt>
                      <dd className="text-ink">{p.buyer}</dd>
                    </div>
                    <div>
                      <dt className="text-[13px] text-muted">Why</dt>
                      <dd className="text-body">{p.why}</dd>
                    </div>
                    <div>
                      <dt className="text-[13px] text-muted">How we set the price</dt>
                      <dd className="text-body">{p.anchor}</dd>
                    </div>
                  </dl>
                </Reveal>
              ))}
            </div>
            <div className="grid gap-10 lg:grid-cols-2 lg:gap-16">
              <Reveal className="flex flex-col gap-6">
                <h3 className="t-h4">What others are paid</h3>
                <ul className="divide-y divide-line border-y border-line">
                  {COMPS.map((c) => (
                    <li key={c.who} className="flex items-baseline justify-between gap-4 py-3.5">
                      <span className="min-w-0">
                        <a
                          href={c.href}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[16px] font-medium text-ink underline decoration-line underline-offset-4 hover:text-primary"
                        >
                          {c.who}
                        </a>
                        <span className="block text-[13px] text-muted">{c.what}</span>
                      </span>
                      <span className="t-num shrink-0 text-[16px] text-ink">{c.pays}</span>
                    </li>
                  ))}
                </ul>
              </Reveal>
              <Reveal delay={0.1} className="flex flex-col gap-6">
                <h3 className="t-h4">What it costs to run</h3>
                <ul className="divide-y divide-line border-y border-line text-[16px]">
                  <li className="flex items-baseline justify-between gap-4 py-3.5">
                    <span className="text-body">Data for one more stock, per month</span>
                    <NumberDrawer provenance={prov.data} className="t-num shrink-0 text-ink">
                      ${estimates.unit.dataCostPerStockMonthUsd.toFixed(2)}
                    </NumberDrawer>
                  </li>
                  <li className="flex items-baseline justify-between gap-4 py-3.5">
                    <span className="text-body">
                      Price API customers needed to cover data and hosting
                    </span>
                    <span className="t-num shrink-0 text-ink">
                      {estimates.unit.breakevenAccounts}
                    </span>
                  </li>
                  <li className="flex items-baseline justify-between gap-4 py-3.5">
                    <span className="text-body">Price API gross margin at 10 customers</span>
                    <span className="t-num shrink-0 text-ink">
                      {Math.round(estimates.unit.priceApiMarginAt10 * 100)}%
                    </span>
                  </li>
                  <li className="flex items-baseline justify-between gap-4 py-3.5">
                    <span className="text-body">Our fee on one $10,000 NVDA weekend policy</span>
                    <NumberDrawer provenance={prov.coverPolicy} className="t-num shrink-0 text-ink">
                      ${policy.feeUsd.toFixed(2)}
                    </NumberDrawer>
                  </li>
                </ul>
                <p className="text-[13px] leading-5 text-muted">
                  The margin budgets {usd(assumptions.dataBudgetMonthlyUsd)} a month for a CoinGecko
                  licence that allows resale, whose price is not public, and{" "}
                  {usd(assumptions.infraBudgetMonthlyUsd)} for hosting. Salaries are not included.
                </p>
              </Reveal>
            </div>
          </div>
        </Section>

        <Section id="path" tinted>
          <div className="flex flex-col gap-10 md:gap-[60px]">
            <SectionHeader tag="Path to market" title="Earn trust, then charge for it" />
            <ol className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
              {PATH.map((p, i) => (
                <li key={p.step}>
                  <Reveal
                    delay={i * 0.08}
                    className="flex h-full flex-col gap-3 rounded-card border border-line bg-white p-6"
                  >
                    <span className="text-[14px] font-medium text-primary">{p.step}</span>
                    <h3 className="text-[18px] leading-6 font-semibold text-ink">{p.title}</h3>
                    <p className="text-[15px] leading-6 text-body text-pretty">{p.text}</p>
                  </Reveal>
                </li>
              ))}
            </ol>
            <Reveal
              className="grid gap-8 rounded-card border border-line bg-white p-6 md:p-10 lg:grid-cols-3 lg:gap-12"
              data-testid="honest"
            >
              <div className="flex flex-col gap-3">
                <h3 className="t-h4">Why would a lender pay?</h3>
                <p className="text-[15px] leading-6 text-body text-pretty">
                  Friday’s price misvalued the deposits in Kamino’s xStocks reserves by{" "}
                  <NumberDrawer provenance={mispriced} className="t-num text-ink">
                    {fmtCompactUsd(RECORD.preopen.depositsMispricedUsd.frozen)}
                  </NumberDrawer>{" "}
                  in total, over every past weekend we scored. Ours, taken before Monday’s open,
                  misvalued them by{" "}
                  <NumberDrawer provenance={mispriced} className="t-num text-ink">
                    {fmtCompactUsd(RECORD.preopen.depositsMispricedUsd.ours)}
                  </NumberDrawer>
                  . That is collateral priced wrong, not money lost.
                </p>
              </div>
              <div className="flex flex-col gap-3">
                <h3 className="t-h4">Why not just use Chainlink or Pyth?</h3>
                <p className="text-[15px] leading-6 text-body text-pretty">
                  Use them. Chainlink has sold weekend stock prices since 29 October, with Aave as
                  its first partner. Unfreeze is the second opinion: it shows every source and
                  weight, grades its own confidence, and publishes how far off it was after every
                  weekend.
                </p>
              </div>
              <div className="flex flex-col gap-3">
                <h3 className="t-h4">What we have not proved</h3>
                <p className="text-[15px] leading-6 text-body text-pretty">
                  Unfreeze has no customers, revenue or design partners yet. Cover runs on devnet
                  with test money. Our price beat Friday’s on{" "}
                  <NumberDrawer provenance={mispriced} className="t-num text-ink">
                    {Math.round(RECORD.preopen.closer * 100)}%
                  </NumberDrawer>{" "}
                  of past stock-weekends, short of the 80% bar we set ourselves.
                </p>
              </div>
            </Reveal>
            <div className="flex flex-col items-center justify-center gap-4 sm:flex-row">
              <Button href="/app/called-shot">See the scorecard</Button>
              <Button
                href="https://github.com/Adityaakr/unfreeze-market/blob/main/docs/market.md"
                variant="white"
              >
                Read the method and sources
              </Button>
            </div>
          </div>
        </Section>
      </main>
      <SiteFooter />
    </>
  );
}
