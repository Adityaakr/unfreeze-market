/**
 * The weekend report for curators: the Lender screen's numbers without the drawers, plus every
 * ranked position. One shape feeds the JSON export, the CSV export, the printable page and the
 * webhook, so all four always carry the same numbers.
 */
import type { LenderData, LenderPosition } from "./types";

export const REPORT_DISCLAIMER =
  "Measures risk, not financial advice. Shadow price, band, grade, health at shadow and suggested limits are Unfreeze computations, not CoinGecko fields. Data by CoinGecko API.";

export interface WeekendReport {
  kind: "unfreeze.lender.weekend-report";
  version: 1;
  title: string;
  generatedAt: string;
  mode: LenderData["mode"];
  market: { key: string; label: string; markets: string[] };
  loansAsOf: string | null;
  checkpoints: { freezeStart: string; t1: string; t2: string; phase: string };
  totals: { loans: number; debtUsd: number; collateralUsd: number; borrowers: number };
  debtAtRisk: { debtUsd: number; loans: number; shareOfDebt: number | null };
  watchList: { debtUsd: number; loans: number };
  scenarios: {
    gap: number;
    liquidatableDebtUsd: number;
    liquidatableLoans: number;
    shortfallUsd: number;
    depthCover: number | null;
  }[];
  concentration: { top5Share: number | null; top: { borrower: string; debtUsd: number }[] };
  stalePriceBorrowing: {
    drawnPastShadowLimitUsd: number;
    capacityOpenOnlyAtFrozenPriceUsd: number;
    wallets: { wallet: string; loans: number; overUsd: number; openUsd: number }[];
  };
  assets: {
    asset: string;
    grade: string | null;
    oracle: number | null;
    shadow: number | null;
    bandLow: number | null;
    gap: number | null;
    loans: number;
    debtUsd: number;
    collateralUsd: number;
    depth2pctUsd: number | null;
  }[];
  suggestedLimits: { asset: string; kind: string; value: number | null; text: string }[];
  topRisks: ReportPosition[];
  positions?: ReportPosition[];
  method: string[];
  sources: string[];
  disclaimer: string;
}

export interface ReportPosition {
  rank: number;
  loan: string;
  protocol: string;
  market: string;
  owner: string | null;
  collateral: string;
  debtUsd: number;
  collateralUsd: number;
  healthNow: number | null;
  healthShadow: number | null;
  healthBandLow: number | null;
  distanceToLiquidation: number | null;
  liquidationPrice: number | null;
  lowConfidence: boolean;
  staleOverUsd: number;
  staleOpenUsd: number;
}

const pos = (p: LenderPosition, i: number): ReportPosition => ({
  rank: i + 1,
  loan: p.id,
  protocol: p.protocol,
  market: p.marketName,
  owner: p.owner,
  collateral: p.assets.join("+"),
  debtUsd: round(p.debtUsd, 2),
  collateralUsd: round(p.collateralUsd, 2),
  healthNow: roundN(p.health.now, 4),
  healthShadow: roundN(p.health.shadow, 4),
  healthBandLow: roundN(p.health.conservative, 4),
  distanceToLiquidation: roundN(p.distance, 4),
  liquidationPrice: roundN(p.liquidationPrice, 4),
  lowConfidence: p.lowConfidence,
  staleOverUsd: round(p.staleOverUsd, 2),
  staleOpenUsd: round(p.staleOpenUsd, 2),
});

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;
const roundN = (v: number | null, d: number) => (v === null ? null : round(v, d));

export function buildReport(
  d: LenderData,
  all: LenderPosition[],
  withPositions = false,
): WeekendReport {
  return {
    kind: "unfreeze.lender.weekend-report",
    version: 1,
    title: `Weekend report: ${d.market.label}`,
    generatedAt: d.computedAt,
    mode: d.mode,
    market: { key: d.market.key, label: d.market.label, markets: d.market.markets },
    loansAsOf: d.loansAsOf,
    checkpoints: {
      freezeStart: d.clock.freezeStart,
      t1: d.clock.t1,
      t2: d.clock.t2,
      phase: d.clock.phase,
    },
    totals: {
      loans: d.totals.loans,
      debtUsd: round(d.totals.debtUsd, 2),
      collateralUsd: round(d.totals.collateralUsd, 2),
      borrowers: d.totals.owners,
    },
    debtAtRisk: {
      debtUsd: round(d.debtAtRisk.debtUsd, 2),
      loans: d.debtAtRisk.count,
      shareOfDebt: roundN(d.debtAtRisk.share, 6),
    },
    watchList: { debtUsd: round(d.watch.debtUsd, 2), loans: d.watch.count },
    scenarios: d.scenarios.map((s) => ({
      gap: s.gap,
      liquidatableDebtUsd: round(s.liquidatableDebtUsd, 2),
      liquidatableLoans: s.liquidatableCount,
      shortfallUsd: round(s.shortfallUsd, 2),
      depthCover: roundN(s.depthCover, 4),
    })),
    concentration: {
      top5Share: roundN(d.concentration.share, 6),
      top: d.concentration.top.map((o) => ({ borrower: o.owner, debtUsd: round(o.debtUsd, 2) })),
    },
    stalePriceBorrowing: {
      drawnPastShadowLimitUsd: round(d.stale.overUsd, 2),
      capacityOpenOnlyAtFrozenPriceUsd: round(d.stale.openUsd, 2),
      wallets: d.stale.byWallet.map((w) => ({
        wallet: w.wallet,
        loans: w.loans,
        overUsd: round(w.overUsd, 2),
        openUsd: round(w.openUsd, 2),
      })),
    },
    assets: d.assets.map((a) => ({
      asset: a.asset,
      grade: a.grade,
      oracle: a.oracle,
      shadow: a.shadow,
      bandLow: a.bandLow,
      gap: roundN(a.gap, 6),
      loans: a.loans,
      debtUsd: round(a.debtUsd, 2),
      collateralUsd: round(a.collateralUsd, 2),
      depth2pctUsd: roundN(a.depth2pctUsd, 2),
    })),
    suggestedLimits: d.limits.map((l) => ({
      asset: l.asset,
      kind: l.kind,
      value: l.value,
      text: l.text,
    })),
    topRisks: all.slice(0, 10).map(pos),
    positions: withPositions ? all.map(pos) : undefined,
    method: [
      "Loans: the recorder's latest snapshot of every Kamino obligation and Jupiter Lend position with a tokenized-stock collateral leg and debt.",
      "Health H = Σ collateral value × liquidation threshold / Σ debt × borrow factor; at shadow, stock legs are scaled by shadow / oracle of the loan's own market; at band low by band low / oracle.",
      "Debt at risk: loans with H < 1 at the band low. Watch: 1 ≤ H at shadow < 1.15. Grade C or missing shadows are left out and listed as low confidence.",
      "Scenarios: every stock at frozen price × (1 + g); liquidatable loans sell all stock collateral; concession = min(50%, 1% × sold / depth within 2%); shortfall = Σ max(0, debt − proceeds).",
      "Depth within 2%: 0.5% of Solana pool reserves (constant-product bound).",
      "Stale-price borrowing: debt that passes at the frozen price and fails at the shadow price (capacity = Σ value × max LTV), and capacity open only at the frozen price.",
    ],
    sources: [
      "Unfreeze recorder /api/loans, /api/assets, /api/quotes (CoinGecko perps, RWA tickers, Solana pools)",
      "Kamino klend obligations, Jupiter Lend vault positions (mainnet reads)",
      "@unfreeze/engine marketStress functions",
    ],
    disclaimer: REPORT_DISCLAIMER,
  };
}

const csvCell = (v: unknown): string => {
  if (v === null || v === undefined) return "";
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV of every ranked position, with the summary as leading comment lines. */
export function reportCsv(r: WeekendReport): string {
  const lines: string[] = [
    `# ${r.title}`,
    `# generated ${r.generatedAt} · loans as of ${r.loansAsOf ?? ""} · mode ${r.mode}`,
    `# total debt ${r.totals.debtUsd} · debt at risk ${r.debtAtRisk.debtUsd} (${r.debtAtRisk.loans} loans) · watch ${r.watchList.debtUsd} (${r.watchList.loans} loans)`,
    ...r.scenarios.map(
      (s) =>
        `# scenario ${Math.round(s.gap * 100)}%: liquidatable ${s.liquidatableDebtUsd} (${s.liquidatableLoans} loans), shortfall ${s.shortfallUsd}, depth cover ${s.depthCover ?? ""}`,
    ),
    `# top-5 concentration ${r.concentration.top5Share ?? ""} · stale drawn ${r.stalePriceBorrowing.drawnPastShadowLimitUsd} · stale open ${r.stalePriceBorrowing.capacityOpenOnlyAtFrozenPriceUsd}`,
    `# ${r.disclaimer}`,
  ];
  const cols: (keyof ReportPosition)[] = [
    "rank",
    "loan",
    "protocol",
    "market",
    "owner",
    "collateral",
    "debtUsd",
    "collateralUsd",
    "healthNow",
    "healthShadow",
    "healthBandLow",
    "distanceToLiquidation",
    "liquidationPrice",
    "lowConfidence",
    "staleOverUsd",
    "staleOpenUsd",
  ];
  lines.push(cols.join(","));
  for (const p of r.positions ?? r.topRisks) lines.push(cols.map((c) => csvCell(p[c])).join(","));
  return lines.join("\n") + "\n";
}
