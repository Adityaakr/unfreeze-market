/**
 * Lender stress for one market, from the recorder's latest loan snapshot and the Desk's shadow
 * prices. Pure (no server imports): the measures are @unfreeze/engine's lender functions.
 *
 * Units. The recorder stores each leg's USD value at the market's own oracle (Kamino: the
 * obligation's stored values from its last refresh; Jupiter: the vault oracle). Each loan is
 * restated in "oracle dollars": a leg of value V becomes amount V at price 1, and a stock leg is
 * repriced by the ratio shadow / oracle of the loan's own market (invariant 4). Health, capacity
 * and scenarios are unchanged by that scaling; per-share prices come back as ratio × oracle.
 *
 * Kamino exposes the obligation's liquidation and borrow limits, not each leg's threshold, so every
 * leg takes the obligation's average: theta = liquidation_borrow / deposited and
 * maxLtv = allowed_borrow / deposited. Exact for single-stock loans, an average for mixed ones.
 */
import {
  borrowCapacity,
  concentration,
  D,
  debtAtRisk,
  debtValue,
  dec,
  DEFAULT_SCENARIOS,
  scenarioShortfall,
  stalePriceBorrowing,
  sum,
  viewLoan,
  watchList,
  ZERO,
  type Dec,
  type FreezeAction,
  type Loan,
  type RankedLoan,
  type ShadowQuoteForLoan,
} from "@unfreeze/engine";
import { fmtCompactUsd, fmtPct, fmtUsd } from "@/lib/format";
import { marketSafeLtv } from "@/lib/track";
import type { Clock, DataMode, DeskRow } from "@/lib/desk/types";
import type {
  AssetStress,
  LenderData,
  LenderMarketOption,
  LenderPosition,
  ScenarioView,
  StaleWallet,
  SuggestedLimit,
} from "./types";

import {
  RECORDER_LOANS_SOURCE as RECORDER_LOANS,
  RECORDER_POOLS_SOURCE as RECORDER_POOLS,
  SHADOW_SOURCE as SHADOW_SRC,
} from "./sources";
/** Positions returned to the screen; the CSV export carries every loan. */
export const POSITIONS_CAP = 250;
/** Constant-product pool: selling 0.5% of total reserve moves the price about 2%. */
export const DEPTH_PER_RESERVE = "0.005";

export interface RecLeg {
  asset?: string;
  symbol: string;
  mint?: string;
  market_value_usd?: string;
  valueUsd?: string;
  liquidationThreshold?: string;
  maxLtv?: string;
  bf_adjusted_usd?: string;
  borrowFactor?: string;
  isStock?: boolean;
}

export interface RecLoanRow {
  minute: string;
  protocol: "kamino" | "jupiter";
  market: string;
  account: string;
  owner: string | null;
  collateral: RecLeg[];
  debt: RecLeg[];
  deposited_value_usd: string | null;
  debt_value_usd: string | null;
  bf_adjusted_debt_usd: string | null;
  allowed_borrow_usd: string | null;
  liquidation_borrow_usd: string | null;
  extra: Record<string, unknown> | null;
}

export interface PoolInfo {
  asset: string;
  pools: { reserveUsd: number }[];
}

const KAMINO_MARKETS: Record<string, { key: string; label: string }> = {
  "5wJeMrUYECGq41fxRESKALVcHnNX26TAWy4W98yULsua": {
    key: "kamino-xstocks",
    label: "Kamino xStocks",
  },
  "8BNUWRSibVasaAmhYpBCFpGgMisGKfVAf9ho3Cmf6vjr": {
    key: "kamino-sentora",
    label: "Kamino Sentora xStocks",
  },
  CF32kn7AY8X1bW7ZkGcHc4X9ZWTxqKGCJk6QwrQkDcdw: {
    key: "kamino-opening-bell",
    label: "Kamino Opening Bell",
  },
  B7a2Dmdnfg8zfZX2814d6Xo6ctxs22jnTuCcjTq5KcPD: { key: "kamino-strcx", label: "Kamino STRCx" },
};
const ORDER = [
  "kamino-xstocks",
  "kamino-opening-bell",
  "jupiter",
  "kamino-sentora",
  "kamino-strcx",
  "all",
];
export const DEFAULT_MARKET = "kamino-xstocks";

const isFiniteStr = (s: string | null | undefined): s is string =>
  s !== null && s !== undefined && s !== "" && Number.isFinite(Number(s));
const decOr = (s: string | null | undefined, fallback: Dec | null = null): Dec | null =>
  isFiniteStr(s) ? dec(s) : fallback;

export function marketKeyOf(row: Pick<RecLoanRow, "protocol" | "market">): string {
  if (row.protocol === "jupiter") return "jupiter";
  return KAMINO_MARKETS[row.market]?.key ?? `kamino-${row.market.slice(0, 8).toLowerCase()}`;
}

function marketLabelOf(row: RecLoanRow): string {
  if (row.protocol === "jupiter") return "Jupiter Lend stock vaults";
  const name = typeof row.extra?.market_name === "string" ? row.extra.market_name : null;
  return KAMINO_MARKETS[row.market]?.label ?? `Kamino ${name ?? row.market.slice(0, 6)}`;
}

export function loanMarketName(row: RecLoanRow): string {
  if (row.protocol === "jupiter")
    return typeof row.extra?.vault === "string" ? row.extra.vault : "Jupiter Lend vault";
  const name = typeof row.extra?.market_name === "string" ? row.extra.market_name : null;
  return name ? `Kamino ${name}` : (KAMINO_MARKETS[row.market]?.label ?? "Kamino");
}

/** "TSLAx" → "TSLA"; FWDI and GLXY are already tickers. */
export function legAsset(leg: RecLeg, known: Set<string>): string | null {
  if (leg.asset && known.has(leg.asset)) return leg.asset;
  const s = leg.symbol.toUpperCase();
  if (known.has(s)) return s;
  if (s.endsWith("X") && known.has(s.slice(0, -1))) return s.slice(0, -1);
  return null;
}

export interface BuiltLoan {
  row: RecLoanRow;
  loan: Loan;
  key: string;
  stocks: string[];
  debtUsd: Dec;
  collateralUsd: Dec;
}

/** Recorder row → engine Loan in oracle dollars. Null when it has no debt or no stock leg. */
export function toEngineLoan(row: RecLoanRow, known: Set<string>): BuiltLoan | null {
  const deposited = decOr(row.deposited_value_usd);
  const kaminoTheta =
    row.protocol === "kamino" && deposited && deposited.gt(0)
      ? (decOr(row.liquidation_borrow_usd)?.div(deposited) ?? null)
      : null;
  const kaminoMaxLtv =
    row.protocol === "kamino" && deposited && deposited.gt(0)
      ? (decOr(row.allowed_borrow_usd)?.div(deposited) ?? null)
      : null;
  const jupLiq = typeof row.extra?.liquidation_ltv === "string" ? row.extra.liquidation_ltv : null;
  const collateral: Loan["collateral"] = [];
  const stocks = new Set<string>();
  for (const c of row.collateral) {
    const v = decOr(c.market_value_usd ?? c.valueUsd);
    if (!v || v.lte(0)) continue;
    const asset = legAsset(c, known);
    const theta =
      row.protocol === "kamino" ? kaminoTheta : decOr(c.liquidationThreshold, decOr(jupLiq));
    if (!theta) return null;
    const maxLtv = row.protocol === "kamino" ? (kaminoMaxLtv ?? theta) : decOr(c.maxLtv, theta)!;
    if (asset) stocks.add(asset);
    collateral.push({
      asset: asset ?? `${c.symbol}:${c.mint ?? ""}`,
      amount: v,
      oraclePrice: "1",
      liquidationThreshold: theta,
      maxLtv,
      isStock: asset !== null,
    });
  }
  if (stocks.size === 0) return null;
  const debt: Loan["debt"] = [];
  for (const d of row.debt) {
    const v = decOr(d.market_value_usd ?? d.valueUsd);
    if (!v || v.lte(0)) continue;
    const bf =
      row.protocol === "kamino"
        ? (decOr(d.bf_adjusted_usd)?.div(v) ?? dec(1))
        : decOr(d.borrowFactor, dec(1))!;
    debt.push({ asset: d.symbol, amount: v, price: "1", borrowFactor: bf });
  }
  if (debt.length === 0) return null;
  const loan: Loan = {
    id: row.account,
    owner: row.owner ?? row.account,
    market: row.market,
    collateral,
    debt,
  };
  return {
    row,
    loan,
    key: marketKeyOf(row),
    stocks: [...stocks],
    debtUsd: sum(debt.map((d) => dec(d.amount))),
    collateralUsd: sum(collateral.map((c) => dec(c.amount))),
  };
}

/** Shadow ratio (shadow / oracle) of a stock in one market, with the band low ratio. */
export interface Ratio {
  asset: string;
  market: string;
  oracle: number;
  shadow: number;
  bandLow: number;
  grade: DeskRow["grade"];
  price: Dec;
  low: Dec;
}

export function ratioFor(rows: Map<string, DeskRow>, asset: string, market: string): Ratio | null {
  const r = rows.get(asset);
  if (!r || r.shadow === null || !r.band) return null;
  const m = r.markets.find((x) => x.market === market);
  if (!m || m.oracle === null || !(m.oracle > 0)) return null;
  return {
    asset,
    market,
    oracle: m.oracle,
    shadow: r.shadow,
    bandLow: r.band[0],
    grade: r.grade,
    price: dec(String(r.shadow)).div(dec(String(m.oracle))),
    low: dec(String(r.band[0])).div(dec(String(m.oracle))),
  };
}

export function marketOptions(built: BuiltLoan[]): LenderMarketOption[] {
  const by = new Map<string, LenderMarketOption>();
  const all: LenderMarketOption = {
    key: "all",
    label: "All stock markets",
    protocol: "all",
    markets: [],
    loans: 0,
    debtUsd: 0,
  };
  for (const b of built) {
    const o =
      by.get(b.key) ??
      ({
        key: b.key,
        label: marketLabelOf(b.row),
        protocol: b.row.protocol,
        markets: [],
        loans: 0,
        debtUsd: 0,
      } satisfies LenderMarketOption);
    if (!o.markets.includes(b.row.market)) o.markets.push(b.row.market);
    if (!all.markets.includes(b.row.market)) all.markets.push(b.row.market);
    o.loans += 1;
    o.debtUsd += b.debtUsd.toNumber();
    all.loans += 1;
    all.debtUsd += b.debtUsd.toNumber();
    by.set(b.key, o);
  }
  by.set("all", all);
  const rank = (k: string) => (ORDER.indexOf(k) === -1 ? 50 : ORDER.indexOf(k));
  return [...by.values()].sort((a, b) => rank(a.key) - rank(b.key) || b.debtUsd - a.debtUsd);
}

const n = (d: Dec | null | undefined): number | null =>
  d === null || d === undefined || !d.isFinite() ? null : d.toNumber();
const n0 = (d: Dec): number => (d.isFinite() ? d.toNumber() : 0);

export interface LenderInput {
  mode: DataMode;
  clock: Clock;
  rows: DeskRow[];
  loans: RecLoanRow[];
  pools: PoolInfo[];
  marketKey: string;
  notice?: string | null;
  now?: Date;
}

export interface LenderFull {
  data: LenderData;
  /** Every position (uncapped) for the CSV export. */
  allPositions: LenderPosition[];
}

const shortOwner = (s: string) => (s.length > 12 ? `${s.slice(0, 4)}…${s.slice(-4)}` : s);

export function computeLender(input: LenderInput): LenderFull {
  const now = input.now ?? new Date();
  const deskRows = new Map(input.rows.map((r) => [r.asset, r]));
  const known = new Set(deskRows.keys());
  const built = input.loans
    .map((r) => toEngineLoan(r, known))
    .filter((b): b is BuiltLoan => b !== null);
  const markets = marketOptions(built);
  const market = markets.find((m) => m.key === input.marketKey) ??
    markets.find((m) => m.key === DEFAULT_MARKET) ??
    markets[0] ?? {
      key: input.marketKey,
      label: input.marketKey,
      protocol: "all" as const,
      markets: [],
      loans: 0,
      debtUsd: 0,
    };
  const sel = built.filter((b) => market.key === "all" || b.key === market.key);

  // Depth sellable within 2% per stock, from Solana pool reserves.
  const depth = new Map<string, Dec | null>();
  for (const p of input.pools) {
    const total = sum(p.pools.map((x) => String(x.reserveUsd || 0)));
    depth.set(p.asset, total.gt(0) ? total.mul(DEPTH_PER_RESERVE) : null);
  }
  const depthRecord: Record<string, Dec | null> = {};
  for (const [k, v] of depth) depthRecord[k] = v;

  // Restate every loan at its own market's shadow ratio.
  const ranked: (RankedLoan & { b: BuiltLoan; low: boolean; ratios: Ratio[] })[] = [];
  const actions: FreezeAction[] = [];
  const openByLoan = new Map<string, Dec>();
  const overByLoan = new Map<string, Dec>();
  for (const b of sel) {
    const shadows: Record<string, ShadowQuoteForLoan> = {};
    const shadowPrices: Record<string, Dec> = {};
    const ratios: Ratio[] = [];
    let low = false;
    for (const a of b.stocks) {
      const r = ratioFor(deskRows, a, b.row.market);
      if (!r) {
        low = true;
        continue;
      }
      if (r.grade === "C") low = true;
      ratios.push(r);
      shadows[a] = { price: r.price, bandLow: r.low };
      shadowPrices[a] = r.price;
    }
    const view = viewLoan(b.loan, shadows);
    ranked.push({ loan: b.loan, view, debtUsd: b.debtUsd, b, low, ratios });
    actions.push({
      wallet: b.loan.owner,
      loanId: b.loan.id,
      kind: "borrow",
      atSec: Math.floor(now.getTime() / 1000),
      amountUsd: debtValue(b.loan),
      loanAfter: b.loan,
      shadowPrices,
    });
    const capO = borrowCapacity(b.loan);
    const capS = borrowCapacity(b.loan, shadowPrices);
    const dv = debtValue(b.loan);
    const open = capS.lt(capO) ? capO.minus(D.max(dv, capS)) : ZERO;
    openByLoan.set(b.loan.id, open.gt(0) ? open : ZERO);
  }
  ranked.sort((x, y) => {
    const a = x.view.healthShadow ?? new D(Infinity);
    const c = y.view.healthShadow ?? new D(Infinity);
    return a.cmp(c);
  });

  const totalDebt = sum(sel.map((b) => b.debtUsd));
  const totalColl = sum(sel.map((b) => b.collateralUsd));
  const owners = new Set(sel.map((b) => b.loan.owner)).size;
  // Grade C and missing shadows never drive a verdict: they are left out of the risk counts.
  const confident = ranked.filter((r) => !r.low);
  const dar = debtAtRisk(confident);
  const watch = watchList(confident);
  const watchDebt = sum(watch.map((w) => w.debtUsd));

  const lowIds = new Set(ranked.filter((r) => r.low).map((r) => r.loan.id));
  const stale = stalePriceBorrowing(actions.filter((a) => !lowIds.has(a.loanId)));
  for (const f of stale.flags) overByLoan.set(f.loanId, f.excessUsd);
  const byWallet = new Map<string, StaleWallet>();
  for (const r of ranked) {
    if (r.low) continue;
    const over = overByLoan.get(r.loan.id) ?? ZERO;
    const open = openByLoan.get(r.loan.id) ?? ZERO;
    if (over.lte(0) && open.lte(0)) continue;
    const w = byWallet.get(r.loan.owner) ?? {
      wallet: r.loan.owner,
      loans: 0,
      overUsd: 0,
      openUsd: 0,
    };
    w.loans += 1;
    w.overUsd += over.toNumber();
    w.openUsd += open.toNumber();
    byWallet.set(r.loan.owner, w);
  }
  const staleWallets = [...byWallet.values()].sort(
    (a, b) => b.overUsd + b.openUsd - (a.overUsd + a.openUsd),
  );
  const staleOpen = sum(ranked.filter((r) => !r.low).map((r) => openByLoan.get(r.loan.id) ?? ZERO));

  // Scenarios on the frozen price.
  const loansForScen = sel.map((b) => b.loan);
  const scenarios: ScenarioView[] = DEFAULT_SCENARIOS.map((g) => {
    const s = scenarioShortfall(loansForScen, g, depthRecord);
    const sell = sum(s.assets.map((a) => a.sellUsd));
    const depthSum = sum(s.assets.map((a) => a.depth2pctUsd ?? ZERO));
    const depthKnown = s.assets.every((a) => a.depth2pctUsd !== null);
    const cover = depthKnown && depthSum.gt(0) ? sell.div(depthSum) : null;
    const gp = fmtPct(Number(g), 0);
    return {
      gap: Number(g),
      liquidatableDebtUsd: n0(s.liquidatableDebtUsd),
      liquidatableCount: s.liquidatableCount,
      shortfallUsd: n0(s.shortfallUsd),
      depthCover: n(cover),
      sellUsd: n0(sell),
      assets: s.assets.map((a) => ({
        asset: a.asset,
        sellUsd: n0(a.sellUsd),
        depth2pctUsd: n(a.depth2pctUsd),
        depthCover: n(a.depthCover),
        concession: n0(a.concession),
      })),
      prov: {
        liquidatable: {
          label: `Liquidatable debt at ${gp}`,
          formula:
            "Every stock repriced to O × (1 + g) from its frozen oracle price\nliquidatable when H = Σ value × θ / Σ debt × bf < 1\nengine scenarioShortfall",
          inputs: [
            { name: "g", value: gp },
            { name: "Loans in market", value: String(sel.length) },
            { name: "Loans liquidatable", value: String(s.liquidatableCount) },
          ],
          sources: [RECORDER_LOANS],
          asOf: newestMinute(sel),
        },
        shortfall: {
          label: `Shortfall at ${gp}`,
          formula:
            "All stock collateral of liquidatable loans sold at O × (1 + g)\nconcession c = min(50%, 1% × sold / depth2%) per stock (linear depth model)\nshortfall = Σ max(0, debt − proceeds after c)",
          inputs: s.assets.map((a) => ({
            name: a.asset,
            value: `sell ${fmtCompactUsd(n0(a.sellUsd))} · c ${fmtPct(n0(a.concession), 2, false)}`,
            note: a.depth2pctUsd
              ? `depth ${fmtCompactUsd(n0(a.depth2pctUsd))}`
              : "no depth: c = 50%",
          })),
          sources: [RECORDER_LOANS, RECORDER_POOLS],
          asOf: newestMinute(sel),
        },
        depthCover: {
          label: `Depth cover at ${gp}`,
          formula:
            "Collateral to liquidate / depth sellable within 2%\ndepth2% = 0.5% × Solana pool reserves (constant-product bound)",
          inputs: [
            { name: "To sell", value: fmtCompactUsd(n0(sell)) },
            { name: "Depth within 2%", value: depthKnown ? fmtCompactUsd(n0(depthSum)) : "—" },
          ],
          sources: [RECORDER_POOLS],
          note: "Concentrated-liquidity pools are deeper near the price than a constant-product pool, so this overstates the impact.",
        },
      },
    };
  });

  // Concentration.
  const conc = concentration(loansForScen);
  const concShare = totalDebt.gt(0) ? conc.share : null;

  // Per stock in the selection.
  const assets: AssetStress[] = [];
  const stockSet = new Set(sel.flatMap((b) => b.stocks));
  for (const a of stockSet) {
    const row = deskRows.get(a)!;
    const holders = sel.filter((b) => b.stocks.includes(a));
    const ratio =
      holders.map((h) => ratioFor(deskRows, a, h.row.market)).find((r) => r !== null) ?? null;
    const debtUsd = sum(holders.map((h) => h.debtUsd));
    const coll = sum(
      holders.flatMap((h) =>
        h.loan.collateral.filter((c) => c.asset === a).map((c) => dec(c.amount)),
      ),
    );
    const dp = depth.get(a) ?? null;
    const safe = marketSafeLtv(a, market.key, row.shadow, ratio?.oracle ?? null, row.grade);
    const gap = ratio ? ratio.price.minus(1) : null;
    const gapC = ratio ? ratio.low.minus(1) : null;
    assets.push({
      asset: a,
      name: row.name,
      grade: row.grade,
      oracle: ratio?.oracle ?? null,
      shadow: row.shadow,
      bandLow: row.band?.[0] ?? null,
      gap: n(gap),
      gapConservative: n(gapC),
      loans: holders.length,
      debtUsd: n0(debtUsd),
      collateralUsd: n0(coll),
      depth2pctUsd: n(dp),
      depthCover: dp && dp.gt(0) ? n(coll.div(dp)) : null,
      safeLtv: safe?.safeLtv ?? null,
      maxLtv: safe?.maxLtv ?? null,
      prov: {
        ...(safe ? { safeLtv: safe.prov } : {}),
        gap: {
          label: `${a} gap in ${market.label}`,
          formula:
            "gap = S / O − 1 (O: this market's oracle, per share)\nconservative = band low / O − 1",
          inputs: [
            { name: "S", value: fmtUsd(row.shadow) },
            { name: "Band low", value: fmtUsd(row.band?.[0] ?? null) },
            { name: "O", value: fmtUsd(ratio?.oracle ?? null) },
            { name: "Grade", value: row.grade ?? "—" },
          ],
          sources: [SHADOW_SRC, "Lending oracle of the market (Kamino scope / Jupiter vault)"],
          asOf: row.asOf,
          note: row.grade === "C" ? "Grade C: shown grey, not counted in debt at risk." : undefined,
        },
        depth: {
          label: `${a} depth within 2%`,
          formula:
            "depth2% = 0.5% × Σ Solana pool reserves (constant-product bound)\ncover = collateral / depth2%",
          inputs: [
            {
              name: "Pools",
              value: String(input.pools.find((p) => p.asset === a)?.pools.length ?? 0),
            },
            { name: "depth2%", value: fmtCompactUsd(n(dp)) },
            { name: "Collateral", value: fmtCompactUsd(n0(coll)) },
          ],
          sources: [RECORDER_POOLS],
        },
      },
    });
  }
  assets.sort((x, y) => y.debtUsd - x.debtUsd);

  // Suggested temporary limits (formula outputs for curators; grade C gives none).
  const limits: SuggestedLimit[] = [];
  for (const a of assets) {
    if (a.grade === "C" || a.gapConservative === null) continue;
    if (a.gapConservative < -0.01) {
      limits.push({
        asset: a.asset,
        kind: "haircut",
        value: -a.gapConservative,
        text: `Value ${a.asset} at the band low until T2: a ${fmtPct(-a.gapConservative, 1, false)} haircut on the frozen price.`,
        prov: {
          ...a.prov.gap,
          label: `${a.asset} temporary haircut`,
          formula: "haircut = 1 − band low / O, when the band low sits more than 1% under O",
        },
      });
    }
  }
  if (staleOpen.gt(0)) {
    const top = staleWallets.filter((w) => w.openUsd > 0).length;
    limits.push({
      asset: "*",
      kind: "borrow-pause",
      value: null,
      text: `Pause new borrows against stocks whose shadow sits under the frozen price: ${fmtCompactUsd(staleOpen.toNumber())} of capacity across ${top} wallet${top === 1 ? "" : "s"} exists only at the frozen price.`,
      prov: {
        label: "Stale borrowing capacity",
        formula:
          "Σ max(0, capacity at O − max(debt, capacity at S)) where capacity = Σ value × maxLtv",
        inputs: [{ name: "Total", value: fmtUsd(staleOpen.toNumber(), 0) }],
        sources: [RECORDER_LOANS, SHADOW_SRC],
      },
    });
  }

  const asOf = newestMinute(sel);
  const positionsAll: LenderPosition[] = ranked.map((r) => toPosition(r, overByLoan, openByLoan));

  const data: LenderData = {
    mode: input.mode,
    clock: input.clock,
    market,
    markets,
    loansAsOf: asOf,
    computedAt: now.toISOString(),
    totals: {
      loans: sel.length,
      debtUsd: n0(totalDebt),
      collateralUsd: n0(totalColl),
      owners,
      prov: {
        debt: {
          label: `Total debt, ${market.label}`,
          formula:
            "Σ debt legs at the protocol's own prices (Kamino market value; Jupiter vault oracle)\nloans with a stock collateral leg and debt > 0",
          inputs: [
            { name: "Loans", value: String(sel.length) },
            { name: "Wallets / positions", value: String(owners) },
          ],
          sources: [RECORDER_LOANS],
          asOf,
        },
        collateral: {
          label: `Collateral, ${market.label}`,
          formula: "Σ collateral legs at the frozen oracle price (the market's own value)",
          inputs: [{ name: "Loans", value: String(sel.length) }],
          sources: [RECORDER_LOANS],
          asOf,
        },
      },
    },
    debtAtRisk: {
      debtUsd: n0(dar.debtUsd),
      count: dar.count,
      share: totalDebt.gt(0) ? n(dar.debtUsd.div(totalDebt)) : null,
      prov: {
        label: "Debt at risk",
        formula:
          "Σ debt of loans with H < 1 at the conservative shadow price (band low)\nH = Σ value × θ × (band low / O for stocks) / Σ debt × bf\nengine debtAtRisk",
        inputs: [
          { name: "Loans counted", value: `${dar.count} of ${confident.length}` },
          {
            name: "Left out (grade C or no shadow)",
            value: String(ranked.length - confident.length),
          },
          { name: "Debt", value: fmtUsd(n0(dar.debtUsd), 0) },
        ],
        sources: [RECORDER_LOANS, SHADOW_SRC],
        asOf,
      },
    },
    watch: {
      debtUsd: n0(watchDebt),
      count: watch.length,
      prov: {
        label: "Watch list",
        formula: "Loans with 1 ≤ H at shadow < 1.15\nengine watchList",
        inputs: [
          { name: "Loans", value: String(watch.length) },
          { name: "Debt", value: fmtUsd(n0(watchDebt), 0) },
        ],
        sources: [RECORDER_LOANS, SHADOW_SRC],
        asOf,
      },
    },
    scenarios,
    concentration: {
      share: n(concShare),
      top: conc.topOwners.map((o) => ({
        owner: o.owner,
        debtUsd: n0(o.debtUsd),
        share: totalDebt.gt(0) ? n(o.debtUsd.div(totalDebt)) : null,
      })),
      prov: {
        label: "Concentration",
        formula:
          "Debt of the five largest borrowers / market debt\nborrower = wallet (Jupiter: position)\nengine concentration",
        inputs: conc.topOwners.map((o) => ({
          name: shortOwner(o.owner),
          value: fmtUsd(n0(o.debtUsd), 0),
        })),
        sources: [RECORDER_LOANS],
        asOf,
      },
    },
    stale: {
      overUsd: n0(stale.totalUsd),
      openUsd: n0(staleOpen),
      wallets: staleWallets.length,
      byWallet: staleWallets.slice(0, 25),
      prov: {
        over: {
          label: "Drawn past the shadow limit",
          formula:
            "Per loan: passes at the frozen price (debt ≤ capacity at O) and fails at the shadow price (debt > capacity at S)\nexcess = debt − capacity at S · capacity = Σ value × maxLtv\nengine stalePriceBorrowing",
          inputs: [
            { name: "Loans flagged", value: String(stale.flags.length) },
            { name: "Total", value: fmtUsd(n0(stale.totalUsd), 0) },
          ],
          sources: [RECORDER_LOANS, SHADOW_SRC],
          asOf,
          note: "The recorder's API serves the latest loan snapshot, so this is the loan's standing now, not each borrow's minute. The Replay screen shows freeze-time draws minute by minute for past weekends.",
        },
        open: {
          label: "Capacity open only at the frozen price",
          formula: "Σ max(0, capacity at O − max(debt, capacity at S))",
          inputs: [{ name: "Total", value: fmtUsd(n0(staleOpen), 0) }],
          sources: [RECORDER_LOANS, SHADOW_SRC],
          asOf,
        },
      },
    },
    assets,
    limits,
    positions: positionsAll.slice(0, POSITIONS_CAP),
    positionsTotal: positionsAll.length,
    lowConfidenceLoans: ranked.length - confident.length,
    notice: input.notice ?? null,
  };
  return { data, allPositions: positionsAll };
}

/** Share of a loan's collateral value (at the oracle) held in one stock. */
function shareOf(b: BuiltLoan, asset: string): number {
  if (!b.collateralUsd.gt(0)) return 0;
  const v = sum(b.loan.collateral.filter((c) => c.asset === asset).map((c) => dec(c.amount)));
  return v.div(b.collateralUsd).toNumber();
}

function newestMinute(sel: BuiltLoan[]): string | null {
  let m: string | null = null;
  for (const b of sel) if (!m || b.row.minute > m) m = b.row.minute;
  return m;
}

function toPosition(
  r: RankedLoan & { b: BuiltLoan; low: boolean; ratios: Ratio[] },
  over: Map<string, Dec>,
  open: Map<string, Dec>,
): LenderPosition {
  const v = r.view;
  // Weakest stock leg: the smallest distance to liquidation at shadow.
  let weakest: { asset: string; distance: Dec | null; lp: Dec | null } | null = null;
  for (const a of v.assets) {
    if (
      !weakest ||
      (a.distanceShadow && (!weakest.distance || a.distanceShadow.lt(weakest.distance)))
    )
      weakest = { asset: a.asset, distance: a.distanceShadow, lp: a.liquidationPrice };
  }
  const ratio = weakest ? r.ratios.find((x) => x.asset === weakest!.asset) : undefined;
  const lpShare = weakest?.lp && ratio ? weakest.lp.mul(dec(String(ratio.oracle))) : null;
  const row = r.b.row;
  const hs = n(v.healthShadow);
  return {
    id: r.loan.id,
    protocol: row.protocol,
    market: row.market,
    marketName: loanMarketName(row),
    owner: row.owner,
    assets: r.b.stocks,
    debtSymbols: [...new Set(row.debt.map((d) => d.symbol))],
    collateralUsd: n0(r.b.collateralUsd),
    debtUsd: n0(r.debtUsd),
    health: { now: n(v.healthNow), shadow: hs, conservative: n(v.healthConservative) },
    distance: n(weakest?.distance ?? null),
    liquidationPrice: n(lpShare),
    liquidationAsset: weakest?.asset ?? null,
    lowConfidence: r.low,
    staleOverUsd: n0(over.get(r.loan.id) ?? ZERO),
    staleOpenUsd: n0(open.get(r.loan.id) ?? ZERO),
    openHref:
      `/api/lender/open?loan=${encodeURIComponent(r.loan.id)}` +
      (row.owner ? `&owner=${row.owner}` : ""),
    ratios: r.ratios.map((x) => ({
      asset: x.asset,
      shadow: x.shadow,
      oracle: x.oracle,
      grade: x.grade,
      share: shareOf(r.b, x.asset),
    })),
  };
}
