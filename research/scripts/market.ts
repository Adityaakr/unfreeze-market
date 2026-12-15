// Market size and business model, measured across every chain we can read.
//
// Live reads: Unfreeze's own loan book (Kamino, Jupiter Lend), Morpho (every chain), Aave V4 (every
// chain), Hyperliquid builder markets, rwa.xyz, CoinGecko token lists (keyless), DefiLlama fees, the
// recorder's venues and Unfreeze's cover quotes. Figures that cannot be read live are cited with a
// URL, a quote and the day they were checked. Estimates are computed here from those two and from
// the ASSUMPTIONS block, and are labelled as estimates in the output.
// Run: node research/scripts/market.ts      (no key; about three minutes, CoinGecko's public limit)
// Output: research/out/market.json and apps/web/src/data/market.json (the /market page).
import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { fetchJsonCached, OUT_DIR, REPO_DIR, scriptPath, writeOut } from "../lib/common.ts";

const APP = process.env.UNFREEZE_APP ?? "https://unfreeze-market.08quant.workers.dev";
const RECORDER = "https://recorder-production-0e34e716.up.railway.app";
const CG = "https://api.coingecko.com/api/v3";
const STOCKS = ["NVDA", "TSLA", "SPY", "QQQ", "AAPL", "GOOGL", "META", "HOOD", "CRCL", "MSTR", "FWDI", "GLXY", "STRC"];
const COVER_STOCKS = ["NVDA", "TSLA", "SPY", "QQQ", "AAPL", "GOOGL", "MSTR", "META"];

/** Our own choices. Everything here is an assumption, not a measurement. */
const ASSUMPTIONS = {
  priceApiMonthlyUsd: 2500,
  riskDeskMinMonthlyUsd: 1500,
  riskDeskBpsPerYear: 5,
  coverFeeShare: 0.2,
  dataBudgetMonthlyUsd: 2000, // CoinGecko Enterprise (redistribution) is quoted privately: a budget
  infraBudgetMonthlyUsd: 150,
  year3PriceApiAccounts: 20,
  year3RiskDeskAccounts: 5,
  year3CollateralMultiple: 10,
  coverAttachPerWeekend: 0.02,
  scenarioPriceApiAccounts: 200,
};

const get = <T>(url: string, minIntervalMs = 150) => fetchJsonCached<T>(url, { refresh: true, minIntervalMs });
const post = <T>(url: string, body: unknown, minIntervalMs = 150) =>
  fetchJsonCached<T>(url, {
    refresh: true,
    minIntervalMs,
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const now = () => new Date().toISOString();

// ---------------------------------------------------------------- stock-token addresses
interface CgRow { id: string; market_cap: number | null }
async function category(id: string): Promise<CgRow[]> {
  const out: CgRow[] = [];
  for (let page = 1; ; page++) {
    const rows = await get<CgRow[]>(`${CG}/coins/markets?vs_currency=usd&category=${id}&per_page=250&page=${page}`, 20_000);
    out.push(...rows);
    if (rows.length < 250) return out;
  }
}

async function stockAddresses() {
  const stocks = await category("tokenized-stock");
  const etfs = await category("tokenized-exchange-traded-funds-etfs");
  const ids = new Set([...stocks, ...etfs].map((c) => c.id));
  const platforms = await get<{ id: string; chain_identifier: number | null }[]>(`${CG}/asset_platforms`, 20_000);
  const chainOf = new Map(platforms.map((p) => [p.id, p.chain_identifier]));
  const list = await get<{ id: string; platforms: Record<string, string> }[]>(`${CG}/coins/list?include_platform=true`, 20_000);
  const addr = new Set<string>();
  for (const c of list) {
    if (!ids.has(c.id)) continue;
    for (const [p, a] of Object.entries(c.platforms ?? {})) if (a && chainOf.get(p)) addr.add(`${chainOf.get(p)}:${a.toLowerCase()}`);
  }
  // xStocks' ERC-4626 wrappers (wSPYx and the rest) are what Morpho takes; CoinGecko does not list them.
  const CHAIN: Record<string, number> = { Ethereum: 1, BinanceSmartChain: 56, Ink: 57073, HyperEVM: 999, Optimism: 10, Base: 8453, Arbitrum: 42161, XLayer: 196, Mantle: 5000, Monad: 143 };
  const xs = await get<{ nodes: { deployments: Record<string, string>[] }[] }>("https://api.xstocks.fi/api/v1/token");
  for (const t of xs.nodes)
    for (const d of t.deployments) {
      const id = CHAIN[d.network ?? ""];
      for (const a of [d.address, d.wrapperAddressV2, d.wrapperAddress]) if (id && a) addr.add(`${id}:${a.toLowerCase()}`);
    }
  const mcap = new Map([...stocks, ...etfs].map((c) => [c.id, c.market_cap ?? 0]));
  return { addr, tokens: ids.size, marketCapUsd: sum([...mcap.values()]) };
}

// ---------------------------------------------------------------- loans
interface Book { protocol: string; chain: string; debtUsd: number; collateralUsd: number; markets: number; loans: number | null; source: string; opened: string | null }

async function solanaBooks(): Promise<Book[]> {
  const out: Book[] = [];
  for (const [key, protocol] of [["kamino", "Kamino"], ["jupiter", "Jupiter Lend"]] as const) {
    const all = await get<{ markets: { key: string; protocol: string; markets: string[] }[] }>(`${APP}/api/lender?market=all`);
    const groups = all.markets.filter((m) => m.protocol === key);
    const rows = await Promise.all(groups.map((g) => get<{ totals: { loans: number; debtUsd: number; collateralUsd: number } }>(`${APP}/api/lender?market=${g.key}`)));
    out.push({
      protocol,
      chain: "Solana",
      debtUsd: sum(rows.map((r) => r.totals.debtUsd)),
      collateralUsd: sum(rows.map((r) => r.totals.collateralUsd)),
      loans: sum(rows.map((r) => r.totals.loans)),
      markets: sum(groups.map((g) => g.markets.length)),
      source: "Unfreeze recorder: every open obligation and vault position (/api/lender)",
      opened: null,
    });
  }
  return out;
}

async function morphoBooks(addr: Set<string>): Promise<Book[]> {
  type M = { chain: { id: number; network: string }; collateralAsset: { address: string; name: string } | null; state: { borrowAssetsUsd: number | null; collateralAssetsUsd: number | null } | null };
  const query = `query($s:Int!){markets(first:500,skip:$s,orderBy:UniqueKey){items{chain{id network} collateralAsset{address name} state{borrowAssetsUsd collateralAssetsUsd}}}}`;
  const all: M[] = [];
  for (let s = 0; ; s += 500) {
    const r = await post<{ data: { markets: { items: M[] } } }>("https://api.morpho.org/graphql", { query, variables: { s } });
    all.push(...r.data.markets.items);
    if (r.data.markets.items.length < 500) break;
  }
  const by = new Map<string, Book>();
  for (const m of all) {
    if (!m.collateralAsset || !m.state || !addr.has(`${m.chain.id}:${m.collateralAsset.address.toLowerCase()}`)) continue;
    const chain = m.chain.network;
    const b = by.get(chain) ?? { protocol: "Morpho", chain, debtUsd: 0, collateralUsd: 0, markets: 0, loans: null, source: "Morpho API, markets whose collateral address is a tokenized stock or ETF", opened: null };
    b.debtUsd += m.state.borrowAssetsUsd ?? 0;
    b.collateralUsd += m.state.collateralAssetsUsd ?? 0;
    b.markets += 1;
    by.set(chain, b);
  }
  const x = by.get("X Layer");
  if (x) x.opened = "2026-11-18";
  return [...by.values()].filter((b) => b.debtUsd >= 1000);
}

async function aaveBooks(addr: Set<string>): Promise<Book[]> {
  const url = "https://api.aave.com/graphql";
  const { data } = await post<{ data: { chains: { chainId: number; name: string }[] } }>(url, { query: "{chains(request:{query:{filter:MAINNET_ONLY}}){name chainId}}" });
  type R = { spoke: { name: string }; canUseAsCollateral: boolean; asset: { underlying: { address: string } }; summary: { supplied: { exchange: { value: string } }; borrowed: { exchange: { value: string } } } };
  const out: Book[] = [];
  for (const c of data.chains) {
    const r = await post<{ data: { reserves: R[] } }>(url, { query: `{reserves(request:{query:{chainIds:[${c.chainId}]}}){spoke{name} canUseAsCollateral asset{underlying{address}} summary{supplied{exchange{value}} borrowed{exchange{value}}}}}` });
    const spokes = Map.groupBy(r.data.reserves, (x) => x.spoke.name);
    for (const rows of spokes.values()) {
      const coll = rows.filter((x) => x.canUseAsCollateral);
      // Only spokes whose every collateral is a stock: all of their debt is then stock-backed.
      if (!coll.length || !coll.every((x) => addr.has(`${c.chainId}:${x.asset.underlying.address.toLowerCase()}`))) continue;
      out.push({
        protocol: "Aave V4",
        chain: c.name,
        debtUsd: sum(rows.map((x) => Number(x.summary.borrowed.exchange.value))),
        collateralUsd: sum(coll.map((x) => Number(x.summary.supplied.exchange.value))),
        markets: coll.length,
        loans: null,
        source: "Aave V4 API, spokes whose every collateral is a tokenized stock",
        opened: "2026-09-25",
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------- perps
async function hyperliquid() {
  const info = <T>(b: unknown) => post<T>("https://api.hyperliquid.xyz/info", b, 1300);
  const cats = new Map(await info<[string, string][]>({ type: "perpCategories" }));
  const dexs = (await info<({ name: string } | null)[]>({ type: "perpDexs" })).filter((d) => d !== null);
  const coins: { coin: string; oi: number; vol: number }[] = [];
  for (const d of dexs) {
    const [meta, ctx] = await info<[{ universe: { name: string; isDelisted?: boolean }[] }, { dayNtlVlm: string; openInterest: string; markPx: string }[]]>({ type: "metaAndAssetCtxs", dex: d.name });
    meta.universe.forEach((u, i) => {
      const c = ctx[i];
      if (!c || u.isDelisted || !/^(stocks?|indices|preipo)$/.test(cats.get(u.name) ?? "")) return;
      coins.push({ coin: u.name, oi: Number(c.openInterest) * Number(c.markPx), vol: Number(c.dayNtlVlm) });
    });
  }
  // Volume through the last three closures (Fri 20:00 to Sun 20:00 ET) and the week between.
  const W = { "2026-11-28": ["2026-11-28T01:00Z", "2026-11-30T01:00Z"], "2026-12-05": ["2026-12-05T01:00Z", "2026-12-07T01:00Z"], "2026-12-12": ["2026-12-12T01:00Z", "2026-12-14T01:00Z"] } as const;
  const weekend: Record<string, number> = Object.fromEntries(Object.keys(W).map((k) => [k, 0]));
  for (const x of coins) {
    if (x.vol < 1e5 && x.oi < 1e5) continue;
    const bars = await info<{ t: number; o: string; c: string; v: string }[]>({ type: "candleSnapshot", req: { coin: x.coin, interval: "1h", startTime: Date.parse("2026-11-28T01:00Z"), endTime: Date.parse("2026-12-14T01:00Z") } });
    for (const b of bars)
      for (const [k, [a, z]] of Object.entries(W))
        if (b.t >= Date.parse(a) && b.t < Date.parse(z)) weekend[k] = (weekend[k] ?? 0) + (Number(b.v) * (Number(b.o) + Number(b.c))) / 2;
  }
  return { asOf: now(), markets: coins.length, openInterestUsd: sum(coins.map((c) => c.oi)), volume24hUsd: sum(coins.map((c) => c.vol)), weekendVolumeUsd: weekend };
}

async function venues() {
  const perp = new Set<string>();
  const spot = new Set<string>();
  let minute = "";
  for (const a of STOCKS) {
    const q = await get<{ minute: string; rows: { source: string; venue: string }[] }>(`${RECORDER}/api/quotes?asset=${a}`);
    minute = q.minute;
    for (const r of q.rows) if (r.source === "perp") perp.add(r.venue); else if (r.source === "ticker") spot.add(r.venue);
  }
  return { asOf: minute, perpVenues: perp.size, spotVenues: spot.size, stocks: STOCKS.length };
}

// ---------------------------------------------------------------- rwa.xyz, fees, cover
async function rwaXyz() {
  const html = await (await fetch("https://app.rwa.xyz/stocks", { headers: { "user-agent": "unfreeze-research/1.0" } })).text();
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const unit: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9 };
  const pick = (re: RegExp) => {
    const m = text.match(re);
    if (!m) throw new Error(`rwa.xyz: ${re} not found`);
    return Number((m[1] ?? "").replace(/,/g, "")) * (unit[m[2] ?? ""] ?? 1);
  };
  const platforms = [...text.matchAll(/ (\d+) ([A-Z][A-Za-z ]*?|bStocks|xStocks) ([\d,]+) \$([\d.]+)([KMB]) /g)].slice(0, 10).map((m) => ({ name: m[2] as string, valueUsd: Number(m[4]) * (unit[m[5] ?? ""] ?? 1) }));
  return {
    asOf: now(),
    valueUsd: pick(/Distributed Value \$([\d.]+)([KMB])/),
    change30d: (/Distributed Value \$[\d.]+[KMB] ▼/.test(text) ? -1 : 1) * pick(/Distributed Value \$[\d.]+[KMB] [▲▼] \+? ?([\d.]+) %/),
    monthlyTransferUsd: pick(/Monthly Transfer Volume \$([\d.]+)([KMB])/),
    holders: pick(/Holders ([\d.]+)([KMB])/),
    platforms,
  };
}

async function spend() {
  const L = "https://api.llama.fi";
  type S = { total30d: number; total1y: number };
  const chainlink = await get<S>(`${L}/summary/fees/chainlink`);
  const pyth = await get<S>(`${L}/summary/fees/pyth-pro`);
  type P = { protocols: { name: string; category: string; total1y: number | null }[] };
  const q = "excludeTotalDataChart=true&excludeTotalDataChartBreakdown=true";
  const fees = await get<P>(`${L}/overview/fees?${q}&dataType=dailyFees`);
  const rev = await get<P>(`${L}/overview/fees?${q}&dataType=dailyRevenue`);
  const total = (p: P, cat: string, skip: RegExp) => sum(p.protocols.filter((x) => x.category === cat && !skip.test(x.name)).map((x) => x.total1y ?? 0));
  // Chainlink is taken from its parent page, so its child is skipped; Geodnet sells GPS corrections.
  const otherOracles = total(fees, "Oracle", /^(Chainlink|Geodnet)/);
  const curators = total(rev, "Risk Curators", /^$/);
  const insurance = total(fees, "Insurance", /^$/);
  return {
    asOf: now(),
    chainlink1yUsd: chainlink.total1y,
    pythPro1yUsd: pyth.total1y,
    pythProLatestMonthUsd: pyth.total30d,
    otherOracles1yUsd: otherOracles,
    curatorRevenue1yUsd: curators,
    insurance1yUsd: insurance,
    total1yUsd: chainlink.total1y + otherOracles + curators + insurance,
    nexusMutual1yUsd: (await get<S>(`${L}/summary/fees/nexus-mutual`)).total1y,
  };
}

async function cover() {
  const rows = [];
  for (const s of COVER_STOCKS) {
    const r = await get<{ terms: { notional: number; strikeBps: number; widthBps: number }; pricing: { premiumUsd: number; expectedPayoutUsd: number } }>(`${APP}/api/cover?stock=${s}`, 1500);
    rows.push({ stock: s, notionalUsd: r.terms.notional, strikeBps: r.terms.strikeBps, widthBps: r.terms.widthBps, premiumUsd: r.pricing.premiumUsd, expectedPayoutUsd: r.pricing.expectedPayoutUsd });
  }
  return { asOf: now(), quotes: rows, meanPremiumRate: sum(rows.map((r) => r.premiumUsd / r.notionalUsd)) / rows.length };
}

/** Figures read on a page, not measured by us. */
const CITED = {
  marginDebt: { value: 1_360_714e6, date: "2026-11-30", checked: "2026-12-15", source: "FINRA, Margin Statistics (debit balances in customers' securities margin accounts, Nov 2026)", url: "https://www.finra.org/rules-guidance/key-topics/margin-accounts/margin-statistics", quote: "Nov-26 1,360,714 ($ millions)" },
  marketDataSpend: { value: 49.2e9, date: "2025-12-31", checked: "2026-12-15", source: "TRG Screen, citing Burton-Taylor (TP ICAP), 2025 spend", url: "https://www.trgscreen.com/market-data-spend-hits-another-record-as-complexity-grows", quote: "$49.2 billion in 2025, up 6.5%" },
  citiEquities2030: { value: 2.6e12, date: "2026-06-01", checked: "2026-12-15", source: "Citi Institute, Tokenization 2030 (base case), via The Asian Banker", url: "https://www.theasianbanker.com/updates-and-articles/citi-institute-projects-5-5t-tokenised-asset-market-by-2030-as-dtcc-nyse-and-nasdaq-embed-tokenisation-in-core-infrastructure", quote: "equivalent to $2.6 trillion in tokenised US equities alone" },
  usEquityMarket: { value: 86e12, date: "2026-06-01", checked: "2026-12-15", source: "Citi Institute, via The Asian Banker", url: "https://www.theasianbanker.com/updates-and-articles/citi-institute-projects-5-5t-tokenised-asset-market-by-2030-as-dtcc-nyse-and-nasdaq-embed-tokenisation-in-core-infrastructure", quote: "approximately 3% of the US public equity market, a $86 trillion total addressable market" },
  stockPerpVolumeNov: { value: 915.7e9, date: "2026-11-30", checked: "2026-12-15", source: "TokenPost, 12 Dec 2026", url: "https://www.tokenpost.com/news/investing/73720", quote: "stock-linked $915.7 billion, up 68.9% on the month" },
  weekendPerpVolumeNov: { value: 83.4e9, date: "2026-11-30", checked: "2026-12-15", source: "TokenPost, 12 Dec 2026 (stocks, commodities and indices together)", url: "https://www.tokenpost.com/news/investing/73720", quote: "$83.4 billion, 7.1% of the monthly total, up 85.8% from October" },
  tokenizedStocksJan: { value: 678e6, date: "2026-01-31", checked: "2026-12-15", source: "Tokenizedpedia, citing rwa.xyz", url: "https://tokenizedpedia.com/", quote: "$678M (Jan 2026 row)" },
  pythPlan: { value: 5000, date: "2026-08-15", checked: "2026-12-15", source: "Solana Compass on Pyth Pro's July report", url: "https://solanacompass.com/news/pyth-pro-reaches-749m-arr-in-july-with-22-monthly-growth-and-3501-market-feeds", quote: "a US Equities plan at $5,000 per month and an All Asset Classes plan at $10,000 per month" },
  llamaRisk: { value: 3e6, date: "2026-05-04", checked: "2026-12-15", source: "Aave governance, LlamaRisk epoch 4 (final ask, GHO; plus 5,000 AAVE)", url: "https://governance.aave.com/t/arfc-renew-llamarisk-as-risk-service-provider-epoch-4/24446", quote: "1.5M GHO payment (immediate); 1.5M GHO stream over 12 months" },
  chaosLabs: { value: 3e6, date: "2025-06-12", checked: "2026-12-15", source: "Aave governance, Chaos Labs renewal, Jul 2025 to Jul 2026", url: "https://governance.aave.com/t/chaos-labs-x-aave-dao-early-renewal-proposal/22346", quote: "Annual Contract Value: $3,000,000 USD" },
  gauntlet: { value: 450e3, date: "2026-10-15", checked: "2026-12-15", source: "Compound forum, Gauntlet Year 6 proposal (was $2.3M; vote result not confirmed)", url: "https://www.comp.xyz/t/compound-x-gauntlet-year-6-renewal/8181", quote: "falls from $2.3M (with insolvency fund) to $450,000" },
  gmxShare: { value: 0.012, date: "2023-04-05", checked: "2026-12-15", source: "GMX governance, Chainlink low-latency feeds", url: "https://gov.gmx.io/t/gmx-v2-new-low-latency-chainlink-feeds/2050", quote: "an allocation of 1.2% of protocol fees generated by the GMX Protocol" },
  coingeckoPlan: { value: 129, date: "2026-12-15", checked: "2026-12-15", source: "CoinGecko API pricing, Analyst: 500k credits a month; resale of API access needs Enterprise", url: "https://www.coingecko.com/en/api/pricing.md", quote: "$129/month" },
};

// ---------------------------------------------------------------- run
const A = ASSUMPTIONS;
const tokens = await stockAddresses();
const books = [...(await solanaBooks()), ...(await aaveBooks(tokens.addr)), ...(await morphoBooks(tokens.addr))].sort((a, b) => b.debtUsd - a.debtUsd);
const loans = {
  asOf: now(),
  debtUsd: sum(books.map((b) => b.debtUsd)),
  collateralUsd: sum(books.map((b) => b.collateralUsd)),
  solanaDebtUsd: sum(books.filter((b) => b.chain === "Solana").map((b) => b.debtUsd)),
  chains: new Set(books.map((b) => b.chain)).size,
  protocols: new Set(books.map((b) => b.protocol)).size,
  books,
};
const [rwa, perps, venue, paid, cov, status] = [await rwaXyz(), await hyperliquid(), await venues(), await spend(), await cover(), await get<{ last24h: { cg_calls_24h: number } }>(`${RECORDER}/status`)];

const marginRatio = CITED.marginDebt.value / CITED.usEquityMarket.value;
const debt2030 = CITED.citiEquities2030.value * marginRatio;
const collateralPerDebt = loans.collateralUsd / loans.debtUsd;
const coverFee = (collateral: number) => collateral * A.coverAttachPerWeekend * cov.meanPremiumRate * 52 * A.coverFeeShare;
const year3 = {
  priceApiUsd: A.year3PriceApiAccounts * A.priceApiMonthlyUsd * 12,
  riskDeskUsd: A.year3RiskDeskAccounts * A.riskDeskMinMonthlyUsd * 12,
  coverUsd: coverFee(loans.collateralUsd * A.year3CollateralMultiple),
};
const scenario2030 = {
  marginRatio,
  stockBackedDebtUsd: debt2030,
  collateralUsd: debt2030 * collateralPerDebt,
  priceApiUsd: A.scenarioPriceApiAccounts * A.priceApiMonthlyUsd * 12,
  riskDeskUsd: (debt2030 * A.riskDeskBpsPerYear) / 1e4,
  coverUsd: coverFee(debt2030 * collateralPerDebt),
};
const callsPerMonth = status.last24h.cg_calls_24h * 30;
const nvda = cov.quotes[0]!;

writeOut(
  "market.json",
  {
    meta: { script: scriptPath(import.meta.url), generatedAt: now(), note: "Measured and cited figures carry a source and a date. estimates.* are computed from them and from assumptions.*" },
    measured: {
      tokens: { listed: tokens.tokens, marketCapUsd: tokens.marketCapUsd, source: "CoinGecko categories Tokenized Stocks and Tokenized ETFs, deduplicated by id" },
      rwa,
      loans,
      hyperliquid: perps,
      venues: venue,
      spend: paid,
      cover: cov,
      recorder: { cgCalls24h: status.last24h.cg_calls_24h, stocks: STOCKS.length },
    },
    cited: CITED,
    assumptions: A,
    estimates: {
      year3: { ...year3, totalUsd: sum(Object.values(year3)) },
      scenario2030: { ...scenario2030, totalUsd: scenario2030.priceApiUsd + scenario2030.riskDeskUsd + scenario2030.coverUsd },
      unit: {
        dataCreditsPerStockMonth: callsPerMonth / STOCKS.length,
        dataCostPerStockMonthUsd: ((callsPerMonth / STOCKS.length) * CITED.coingeckoPlan.value) / 500_000,
        priceApiMarginAt10: 1 - (A.dataBudgetMonthlyUsd + A.infraBudgetMonthlyUsd) / (10 * A.priceApiMonthlyUsd),
        breakevenAccounts: Math.ceil((A.dataBudgetMonthlyUsd + A.infraBudgetMonthlyUsd) / A.priceApiMonthlyUsd),
        coverPolicy: { ...nvda, feeUsd: nvda.premiumUsd * A.coverFeeShare, underwriterUsd: nvda.premiumUsd * (1 - A.coverFeeShare) },
      },
    },
  },
  6,
);
copyFileSync(join(OUT_DIR, "market.json"), join(REPO_DIR, "apps/web/src/data/market.json"));
console.log("copied to apps/web/src/data/market.json");
