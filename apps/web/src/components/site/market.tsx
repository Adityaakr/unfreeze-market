import { NumberDrawer } from "@/components/risk/number-drawer";
import { Button } from "@/components/ui/button";
import { Reveal } from "@/components/ui/reveal";
import { SectionTag } from "@/components/ui/section-tag";
import { fmtCompactUsd } from "@/lib/format";
import { assumptions, cited, citedProv, estimates, fmtBig, measured, prov } from "@/lib/market";

const usd = (v: number) => `$${v.toLocaleString("en-US")}`;

const solanaShare = Math.round((measured.loans.solanaDebtUsd / measured.loans.debtUsd) * 100);

const ROWS = [
  {
    value: fmtBig(cited.marginDebt.value),
    label: "borrowed against stocks in US margin accounts",
    provenance: citedProv("marginDebt", "US margin debt", fmtBig(cited.marginDebt.value)),
  },
  {
    value: fmtBig(cited.stockPerpVolumeNov.value),
    label: "of stock perps traded in November",
    provenance: citedProv(
      "stockPerpVolumeNov",
      "Stock perp volume, Nov 2026",
      fmtBig(cited.stockPerpVolumeNov.value),
    ),
  },
  {
    value: fmtBig(measured.rwa.valueUsd),
    label: "of tokenized stocks across all chains",
    provenance: prov.tokenized,
  },
  {
    value: fmtCompactUsd(measured.loans.debtUsd),
    label: `borrowed against them on ${measured.loans.chains} chains, ${solanaShare}% of it on Solana`,
    provenance: prov.debt,
  },
];

const PAYS = [
  {
    name: "Price API",
    price: `${usd(assumptions.priceApiMonthlyUsd)} a month`,
    who: "for venues, exchanges and wallets",
  },
  {
    name: "Lender risk desk",
    price: `from ${usd(assumptions.riskDeskMinMonthlyUsd)} a month`,
    who: "for lending protocols and curators",
  },
  { name: "Weekend cover", price: "20% of each premium", who: "from borrowers and lenders" },
];

const SIZES = [
  {
    value: fmtBig(cited.marketDataSpend.value),
    label: "Financial market data worldwide",
    provenance: citedProv(
      "marketDataSpend",
      "Global market data spend, 2025",
      fmtBig(cited.marketDataSpend.value),
    ),
  },
  {
    value: fmtCompactUsd(measured.spend.total1yUsd),
    label: "Prices, risk work and cover, on chain",
    provenance: prov.spend,
  },
  {
    value: fmtCompactUsd(estimates.year3.totalUsd),
    label: "Our target in year three",
    provenance: prov.year3,
  },
];

/** Landing section: the market across every chain and the three planned ways to charge. Full page at /market. */
export function MarketBusiness() {
  return (
    <section
      id="market"
      className="scroll-mt-24 bg-off-white px-5 py-20 md:px-[30px] md:py-[100px] lg:py-[140px]"
    >
      <div className="mx-auto grid max-w-[1280px] gap-12 lg:grid-cols-2 lg:gap-20">
        <div className="flex flex-col items-start gap-8">
          <Reveal className="flex flex-col items-start gap-6">
            <SectionTag>Market and business</SectionTag>
            <h2 className="t-h3 text-balance">Every stock on every chain needs a weekend price.</h2>
            <p className="t-body text-pretty">
              Solana is where we started. The same gap exists wherever a stock trades while its
              exchange is closed.
            </p>
          </Reveal>
          <Reveal delay={0.1} className="w-full">
            <ul className="divide-y divide-line border-y border-line">
              {PAYS.map((p) => (
                <li
                  key={p.name}
                  className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-4"
                >
                  <span>
                    <span className="text-[17px] font-medium text-ink">{p.name}</span>
                    <span className="block text-[14px] text-muted">{p.who}</span>
                  </span>
                  <span className="t-num text-[16px] text-ink">{p.price}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[13px] text-muted">Planned prices. Everything is free today.</p>
          </Reveal>
          <Button href="/market">See the market and the model</Button>
        </div>
        <div className="flex flex-col gap-12">
          <Reveal
            delay={0.1}
            className="grid content-start gap-8 sm:grid-cols-2 sm:gap-x-10 sm:gap-y-12"
          >
            {ROWS.map((r) => (
              <div key={r.label} className="flex flex-col gap-2">
                <NumberDrawer
                  provenance={r.provenance}
                  className="t-num self-start text-left text-[40px] leading-none tracking-num text-ink md:text-[48px]"
                >
                  {r.value}
                </NumberDrawer>
                <span className="t-body text-body text-pretty">{r.label}</span>
              </div>
            ))}
          </Reveal>
          <Reveal delay={0.2} className="flex flex-col gap-3">
            <h3 className="text-[17px] font-medium text-ink">Yearly spending we sell into</h3>
            <ul className="divide-y divide-line border-y border-line">
              {SIZES.map((r) => (
                <li key={r.label} className="flex items-baseline justify-between gap-4 py-4">
                  <span className="text-[16px] text-body">{r.label}</span>
                  <NumberDrawer
                    provenance={r.provenance}
                    className="t-num shrink-0 text-[16px] text-ink"
                  >
                    {r.value}
                  </NumberDrawer>
                </li>
              ))}
            </ul>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
