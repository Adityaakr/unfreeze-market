import raw from "@/data/market.json";
import { fmtCompactUsd } from "@/lib/format";
import type { Provenance } from "@/lib/provenance";

/**
 * The market and business figures, from research/scripts/market.ts. `measured` was read live by
 * that script, `cited` comes from a named page, `estimates` is arithmetic on the two plus
 * `assumptions`. Nothing here is typed by hand.
 */
export const MARKET = raw;
export const { measured, cited, assumptions, estimates } = raw;

export type CitedKey = keyof typeof cited;

const { loans, rwa, spend, cover, hyperliquid, venues, tokens } = measured;
const rate = (v: number, d = 2) => `${(v * 100).toFixed(d)}%`;
const usd0 = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;

/** Two decimals for billions and trillions, where one decimal hides the point. */
export function fmtBig(v: number): string {
  for (const [d, u] of [
    [1e12, "T"],
    [1e9, "B"],
  ] as const)
    if (v >= d) return `$${(v / d).toFixed(v / d >= 100 ? 1 : 2).replace(/\.?0+$/, "")}${u}`;
  return fmtCompactUsd(v);
}

export function citedProv(key: CitedKey, label: string, shown: string): Provenance {
  const c = cited[key];
  return {
    label,
    formula: "Published figure, quoted as printed",
    inputs: [
      { name: "Value", value: shown },
      { name: "Quote", value: `“${c.quote}”` },
      { name: "Page checked", value: c.checked },
    ],
    sources: [c.source, c.url],
    asOf: `${c.date}T00:00:00Z`,
  };
}

export const prov = {
  debt: {
    label: "Stock-backed loans on chain",
    formula: "Σ debt of every lending market whose collateral is a tokenized stock or ETF",
    inputs: loans.books.map((b) => ({
      name: `${b.protocol}, ${b.chain}`,
      value: usd0(b.debtUsd),
      note: `${usd0(b.collateralUsd)} collateral`,
    })),
    sources: [...new Set(loans.books.map((b) => b.source)), "research/out/market.json"],
    asOf: loans.asOf,
    note: "Markets are matched by token address, not ticker. Loans on centralized exchanges, which take tokenized stocks as margin, are not public and are not counted.",
  },
  tokenized: {
    label: "Tokenized stocks, all chains",
    formula: "rwa.xyz distributed value",
    inputs: [
      { name: "rwa.xyz", value: fmtBig(rwa.valueUsd) },
      {
        name: "CoinGecko cross-check",
        value: fmtBig(tokens.marketCapUsd),
        note: `${tokens.listed.toLocaleString("en-US")} stock and ETF tokens`,
      },
      { name: "Change over 30 days", value: `${rwa.change30d}%` },
    ],
    sources: ["https://app.rwa.xyz/stocks", tokens.source],
    asOf: rwa.asOf,
  },
  holders: {
    label: "Holders of tokenized stocks",
    formula: "rwa.xyz holder count, all platforms",
    inputs: [
      { name: "Holders", value: `${(rwa.holders / 1e6).toFixed(2)}M` },
      { name: "Monthly transfer volume", value: fmtBig(rwa.monthlyTransferUsd) },
    ],
    sources: ["https://app.rwa.xyz/stocks"],
    asOf: rwa.asOf,
  },
  hlOpenInterest: {
    label: "Open stock perps on Hyperliquid",
    formula: "Σ open interest × mark price, builder markets tagged stocks, indices or pre-IPO",
    inputs: [
      { name: "Markets", value: String(hyperliquid.markets) },
      { name: "24-hour volume", value: fmtBig(hyperliquid.volume24hUsd) },
      ...Object.entries(hyperliquid.weekendVolumeUsd).map(([d, v]) => ({
        name: `Weekend of ${d}`,
        value: fmtBig(v),
        note: "Fri 20:00 to Sun 20:00 ET",
      })),
    ],
    sources: ["Hyperliquid info API: metaAndAssetCtxs, candleSnapshot"],
    asOf: hyperliquid.asOf,
  },
  venues: {
    label: "Perp venues quoting our stocks",
    formula: `Distinct venues with a perp on any of ${venues.stocks} stocks, one minute of data`,
    inputs: [
      { name: "Perp venues", value: String(venues.perpVenues) },
      { name: "Spot venues", value: String(venues.spotVenues) },
    ],
    sources: ["CoinGecko /derivatives and /rwas/{id}/tickers, through our recorder /api/quotes"],
    asOf: venues.asOf,
  },
  spend: {
    label: "What on-chain finance pays today",
    formula: "Chainlink + other price oracles + risk curators + on-chain cover, last 12 months",
    inputs: [
      { name: "Chainlink, fees", value: fmtCompactUsd(spend.chainlink1yUsd) },
      {
        name: "Other price oracles, fees",
        value: fmtCompactUsd(spend.otherOracles1yUsd),
        note: `Pyth Pro is ${fmtCompactUsd(spend.pythPro1yUsd)} of it`,
      },
      { name: "Risk curators, revenue", value: fmtCompactUsd(spend.curatorRevenue1yUsd) },
      { name: "On-chain cover, fees", value: fmtCompactUsd(spend.insurance1yUsd) },
    ],
    sources: ["DefiLlama fees API: Oracle, Risk Curators, Insurance", "https://defillama.com/fees"],
    asOf: spend.asOf,
    note: "Curators are counted by the share they keep, not the yield they pass on. Chainlink's total includes products other than prices.",
  },
  year3: {
    label: "Year-three revenue target",
    formula: "Price API + risk desk + cover fee, per year",
    inputs: [
      {
        name: "Price API",
        value: usd0(estimates.year3.priceApiUsd),
        note: `${assumptions.year3PriceApiAccounts} accounts × ${usd0(assumptions.priceApiMonthlyUsd)} × 12`,
      },
      {
        name: "Lender risk desk",
        value: usd0(estimates.year3.riskDeskUsd),
        note: `${assumptions.year3RiskDeskAccounts} lenders × ${usd0(assumptions.riskDeskMinMonthlyUsd)} × 12`,
      },
      {
        name: "Cover fee",
        value: usd0(estimates.year3.coverUsd),
        note: `${assumptions.year3CollateralMultiple}× today’s collateral × ${rate(assumptions.coverAttachPerWeekend, 0)} covered × ${rate(cover.meanPremiumRate)} premium × 52 × ${rate(assumptions.coverFeeShare, 0)} fee`,
      },
    ],
    sources: ["research/scripts/market.ts, ASSUMPTIONS"],
    asOf: raw.meta.generatedAt,
    note: "An estimate from our own assumptions. Unfreeze has no revenue today.",
  },
  scenario: {
    label: "2030 at our price list",
    formula:
      "loans = tokenized US equities × (US margin debt ÷ US equity market)\nrevenue = loans × 5 bps + cover fee + price API",
    inputs: [
      {
        name: "Tokenized US equities, Citi base case",
        value: fmtBig(cited.citiEquities2030.value),
      },
      { name: "Margin debt ÷ US equities today", value: rate(estimates.scenario2030.marginRatio) },
      {
        name: "Stock-backed loans on chain",
        value: fmtBig(estimates.scenario2030.stockBackedDebtUsd),
      },
      { name: "Risk desk", value: fmtCompactUsd(estimates.scenario2030.riskDeskUsd) },
      { name: "Cover fee", value: fmtCompactUsd(estimates.scenario2030.coverUsd) },
      { name: "Price API", value: fmtCompactUsd(estimates.scenario2030.priceApiUsd) },
    ],
    sources: [cited.citiEquities2030.url, cited.marginDebt.url, "research/scripts/market.ts"],
    asOf: raw.meta.generatedAt,
    note: "A scenario, not a forecast. It is the whole pool at our prices, and it needs Citi's base case to happen.",
  },
  coverPolicy: {
    label: "One weekend policy",
    formula: "premium = fair value + stress loading; fee = 20% of premium",
    inputs: [
      { name: "Covered", value: `${usd0(estimates.unit.coverPolicy.notionalUsd)} of NVDA` },
      { name: "Pays from a drop of", value: "5%, up to 15%" },
      { name: "Premium", value: `$${estimates.unit.coverPolicy.premiumUsd.toFixed(2)}` },
      {
        name: "Modelled payout",
        value: `$${estimates.unit.coverPolicy.expectedPayoutUsd.toFixed(2)}`,
      },
      { name: "Unfreeze fee", value: `$${estimates.unit.coverPolicy.feeUsd.toFixed(2)}` },
    ],
    sources: ["/api/cover?stock=NVDA", "research/out/gaps.json (ten years of weekend gaps)"],
    asOf: cover.asOf,
    note: "Cover runs on devnet with test USDC. No real premium has been collected.",
  },
  data: {
    label: "Data cost per stock",
    formula: "CoinGecko calls per stock per month × plan price ÷ plan credits",
    inputs: [
      { name: "Calls in 24 hours", value: measured.recorder.cgCalls24h.toLocaleString("en-US") },
      { name: "Stocks", value: String(measured.recorder.stocks) },
      { name: "Plan", value: "$129 for 500,000 credits" },
    ],
    sources: ["Recorder /status, last24h.cg_calls_24h", cited.coingeckoPlan.url],
    asOf: raw.meta.generatedAt,
    note: "Selling the feed needs CoinGecko's Enterprise licence, priced privately. The margin below budgets $2,000 a month for it.",
  },
} satisfies Record<string, Provenance>;
