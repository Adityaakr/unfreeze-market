import "server-only";
import {
  bucketFor,
  concessionFromQuote,
  expectedLoss,
  liquidationCost,
  liquidationZ,
  probabilityBelow,
  shouldAct,
  sizeFixes,
  viewLoan,
  dec,
  type ErrorDistribution,
  type Loan as EngineLoan,
  type ProbabilityResult,
} from "@unfreeze/engine";
import type { Loan } from "@unfreeze/lending";
import errDist from "@/data/error-distribution.json";
import { cached, invalidate, withTimeout } from "./cache";
import { clockAt, hoursUntil } from "./clock";
import { shadowProvenance } from "./desk";
import { oracleReadings, symbolToAsset, type OracleRead } from "./oracles";
import { recorderWalletLoans } from "./recorder-loans";
import { recorder } from "./recorder";
import { assetShadow, type AssetShadow } from "./shadow";
import type { Clock, FixQuote, LegView, LoanView, PositionData, ProbabilityView } from "./types";
import { fmtNum, fmtPct, fmtUsd } from "@/lib/format";
import type { Provenance } from "@/lib/provenance";

const ATTR = "Data by CoinGecko API";
const usd = (n: number | null) => fmtUsd(n, n !== null && Math.abs(n) < 10 ? 4 : 2);
const num = (d: { toNumber(): number } | null | undefined) => (d ? d.toNumber() : null);

type Checkpoint = "T1" | "T2";
interface DistFile {
  meta: { sigmaByStock: Record<string, number>; generatedAt: string; script: string };
  checkpoints: Record<
    Checkpoint,
    { buckets: number[][]; sampleSize: number[]; weekends: number[] }
  >;
}
const DIST = errDist as unknown as DistFile;
/** Fallback weekend sigma for a stock outside research/out/gaps.json (pooled median, labelled). */
const DEFAULT_SIGMA = 0.0271;

/**
 * Liquidation terms the Loan model does not carry, read from chain on 12 Dec 2026:
 * Kamino xStocks reserves min/max liquidation bonus 500/1000 bps, market close factor 20%;
 * Jupiter Lend stock vaults liquidation penalty 3%, liquidated by tick, modelled as the full debt.
 */
const LIQ_TERMS = {
  kamino: {
    closeFactor: "0.2",
    bonus: "0.05",
    note: "Kamino: close factor 20%, bonus 5% (up to 10% for deeper breaches)",
  },
  jupiter: {
    closeFactor: "1",
    bonus: "0.03",
    note: "Jupiter Lend: penalty 3%, the whole position modelled as liquidated",
  },
} as const;

export function isWallet(s: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
}

function toEngineLoan(loan: Loan): EngineLoan {
  return {
    id: loan.id,
    owner: loan.owner,
    market: loan.market,
    collateral: loan.collateral.map((c) => {
      const asset = c.isStock ? (symbolToAsset(c.symbol) ?? c.symbol) : `${c.symbol}:${c.mint}`;
      return {
        asset,
        amount: c.uiAmount,
        oraclePrice: dec(c.priceUsd).div(dec(c.multiplier || "1")),
        liquidationThreshold: c.liquidationThreshold,
        maxLtv: c.maxLtv,
        isStock: c.isStock,
      };
    }),
    debt: loan.debt.map((d) => ({
      asset: d.symbol,
      amount: d.uiAmount,
      price: dec(d.priceUsd).div(dec(d.multiplier || "1")),
      borrowFactor: d.borrowFactor,
    })),
  };
}

function probView(
  r: ProbabilityResult,
  cp: Checkpoint,
  hours: number,
  zStar: number,
  sigmas: Record<string, number>,
): ProbabilityView {
  const b = bucketFor(Math.max(0, hours));
  const d = DIST.checkpoints[cp];
  const n = d.sampleSize[b] ?? 0;
  const w = d.weekends[b] ?? 0;
  const passed = hours < 0;
  return {
    p: r.probability,
    studentT: r.studentT,
    sampleSize: n,
    weekends: w,
    lowSample: n < 100,
    bucket: r.bucket,
    hours,
    passed,
    prov: {
      label: `P(liquidated ${cp === "T1" ? "at T1, Sun 20:00 ET" : "by T2, Mon 09:30 ET"})`,
      formula:
        "z* = common standardised move at which health = 1, stocks at S_j × e^(z σ_j)\n" +
        "P = F_bucket(z*), F = empirical distribution of z = ln(R / S) / σ from past weekends" +
        (cp === "T2" ? "\nP(by T2) = max(P(T1), P(T2))" : ""),
      inputs: [
        {
          name: "z*",
          value: Number.isFinite(zStar)
            ? zStar.toFixed(3)
            : zStar > 0
              ? "+∞ (liquidatable now)"
              : "−∞ (no move liquidates)",
        },
        { name: "Hours to checkpoint", value: passed ? "passed" : hours.toFixed(1) },
        { name: "Bucket", value: r.bucket },
        {
          name: "Sample",
          value: `${n.toLocaleString("en-US")} obs, ${w} weekends`,
          note: n < 100 ? "low sample" : undefined,
        },
        { name: "Empirical", value: fmtPct(r.probability, 2, false) },
        { name: "Student-t fit", value: fmtPct(r.studentT, 2, false) },
        ...Object.entries(sigmas).map(([k, v]) => ({
          name: `σ ${k}`,
          value: v.toFixed(4),
          note: "weekend log-gap stdev",
        })),
      ],
      sources: [
        `research/out/error-distribution.json (${DIST.meta.script}, ${DIST.meta.generatedAt.slice(0, 10)})`,
        "research/out/gaps.json (σ, Yahoo Finance daily bars)",
      ],
      note: "Measures risk, not financial advice.",
    },
  };
}

async function sellQuote(
  loan: Loan,
  legMint: string,
  shares: number,
  shadow: number,
): Promise<{ concession: number; method: "jupiter-quote" } | null> {
  const leg = loan.collateral.find((c) => c.mint === legMint);
  const debt = loan.debt[0];
  if (!leg || !debt || shares <= 0) return null;
  try {
    const { getSwapQuote, uiToRaw } = await import("@unfreeze/lending");
    const raw = uiToRaw(String(shares), leg.decimals, leg.multiplier || "1");
    if (raw <= 0n) return null;
    const q = await cached(`jupq:${legMint}:${debt.mint}:${raw}`, 60_000, () =>
      withTimeout(
        getSwapQuote({
          inputMint: legMint,
          outputMint: debt.mint,
          amountRaw: raw,
          taker: loan.owner,
        }),
        8_000,
        "jupiter quote",
      ),
    );
    const outUsd = dec(q.outAmountRaw).div(dec(10).pow(debt.decimals)).mul(dec(debt.priceUsd));
    const c = concessionFromQuote(shares, outUsd, shadow).toNumber();
    return { concession: c, method: "jupiter-quote" };
  } catch {
    return null;
  }
}

export async function buildLoanView(
  loan: Loan,
  shadows: Map<string, AssetShadow | null>,
  oracles: OracleRead[],
  clock: Clock,
  quoteCost: boolean,
): Promise<LoanView> {
  const now = new Date(clock.now);
  const el = toEngineLoan(loan);
  const stockAssets = [...new Set(el.collateral.filter((c) => c.isStock).map((c) => c.asset))];
  const shadowMap: Record<string, { price: string; bandLow: string }> = {};
  for (const a of stockAssets) {
    const s = shadows.get(a);
    if (s) shadowMap[a] = { price: String(s.price), bandLow: String(s.bandLow) };
  }
  const v = viewLoan(el, shadowMap);
  const lowConfidence = stockAssets.some((a) => !shadows.get(a) || shadows.get(a)!.grade === "C");

  // Collateral legs.
  const collateral: LegView[] = loan.collateral.map((c, i) => {
    const e = el.collateral[i]!;
    const s = c.isStock ? (shadows.get(e.asset) ?? null) : null;
    const av = v.assets.find((x) => x.asset === e.asset);
    const oracle = Number(e.oraclePrice);
    const o = oracles.find((x) => x.reserve === c.reserve && x.symbol === c.symbol);
    const amount = Number(c.uiAmount);
    const lp = num(av?.liquidationPrice);
    const ladder: LegView["ladder"] = [];
    if (c.isStock) {
      ladder.push({ label: "Oracle", price: oracle, kind: "oracle" });
      if (s) {
        ladder.push({ label: "Shadow", price: s.price, kind: "shadow" });
        ladder.push({ label: "Band low", price: s.bandLow, kind: "band-low" });
        ladder.push({ label: "Band high", price: s.bandHigh, kind: "band-high" });
      }
      if (lp !== null) ladder.push({ label: "Liquidation", price: lp, kind: "liquidation" });
    }
    return {
      symbol: c.symbol,
      asset: c.isStock ? e.asset : null,
      isStock: c.isStock,
      amount,
      oracle,
      shadow: s?.price ?? null,
      band: s ? [s.bandLow, s.bandHigh] : null,
      grade: s?.grade ?? null,
      oracleUpdatedAt: o?.lastChange ?? null,
      valueOracle: amount * oracle,
      valueShadow: s ? amount * s.price : null,
      threshold: Number(c.liquidationThreshold),
      liquidationPrice: lp,
      distanceShadow: num(av?.distanceShadow),
      distanceConservative: num(av?.distanceConservative),
      ladder,
      prov: {
        oracle: {
          label: `${c.symbol} price in use on ${loan.marketName}`,
          formula: "per share = price per protocol unit / Scaled UI multiplier",
          inputs: [
            { name: "Price per unit", value: usd(Number(c.priceUsd)) },
            { name: "Multiplier", value: c.multiplier },
            { name: "Per share", value: usd(oracle) },
            { name: "Last price change", value: o?.lastChange ?? "—" },
          ],
          sources: [
            loan.protocol === "kamino"
              ? `Kamino reserve ${c.reserve} (klend-sdk)`
              : `Jupiter Lend vault ${c.reserve}`,
          ],
          asOf: loan.readAt,
        },
        shadow: s && e.asset ? shadowProvenance(e.asset, s) : undefined,
        amount: {
          label: `${c.symbol} deposited`,
          formula: "shares = raw / 10^decimals × multiplier",
          inputs: [
            { name: "Raw", value: c.amountRaw },
            { name: "Decimals", value: String(c.decimals) },
            { name: "Multiplier", value: c.multiplier },
            { name: "Shares / tokens", value: fmtNum(amount, 4) },
          ],
          sources: [
            loan.protocol === "kamino"
              ? `Kamino obligation ${loan.id}`
              : `Jupiter Lend position ${loan.id}`,
          ],
          asOf: loan.readAt,
        },
        liquidationPrice:
          lp !== null
            ? {
                label: `${c.symbol} liquidation price`,
                formula: "p* = (D − Σ_{i≠j} n_i p_i θ_i) / (n_j θ_j), other stocks at shadow",
                inputs: [
                  { name: "D (risk-weighted debt)", value: fmtUsd(num(v.debtUsd)) },
                  { name: "n_j (shares)", value: fmtNum(amount, 4) },
                  {
                    name: "θ_j (liquidation threshold)",
                    value: fmtPct(Number(c.liquidationThreshold), 1, false),
                  },
                  { name: "p*", value: usd(lp) },
                ],
                sources: [
                  loan.protocol === "kamino"
                    ? `Kamino obligation ${loan.id}`
                    : `Jupiter Lend position ${loan.id}`,
                  "@unfreeze/engine liquidationPrice",
                ],
                asOf: loan.readAt,
              }
            : undefined,
        distance: av?.distanceShadow
          ? {
              label: `${c.symbol} distance to liquidation`,
              formula: "distance = S / p* − 1 (conservative: band low / p* − 1)",
              inputs: [
                { name: "S", value: usd(s?.price ?? null) },
                { name: "p*", value: usd(lp) },
                { name: "At shadow", value: fmtPct(num(av.distanceShadow)) },
                { name: "Conservative", value: fmtPct(num(av.distanceConservative)) },
              ],
              sources: ["@unfreeze/engine viewLoan"],
              asOf: s?.asOf ?? null,
              note: ATTR,
            }
          : undefined,
      },
    };
  });

  const debt = loan.debt.map((d, i) => ({
    symbol: d.symbol,
    amount: Number(d.uiAmount),
    valueUsd: Number(d.valueUsd),
    prov: {
      label: `${d.symbol} debt`,
      formula: "debt = amount × price × borrow factor",
      inputs: [
        { name: "Amount", value: fmtNum(Number(d.uiAmount), 2) },
        { name: "Price", value: usd(Number(el.debt[i]!.price)) },
        { name: "Borrow factor", value: d.borrowFactor },
      ],
      sources: [
        loan.protocol === "kamino"
          ? `Kamino obligation ${loan.id}`
          : `Jupiter Lend position ${loan.id}`,
      ],
      asOf: loan.readAt,
    } satisfies Provenance,
  }));

  const hNow = num(v.healthNow);
  const hSh = num(v.healthShadow);
  const hCons = num(v.healthConservative);
  const D = num(v.debtUsd) ?? 0;
  const healthProv = (
    label: string,
    which: string,
    h: number | null,
    prices: string,
  ): Provenance => ({
    label,
    formula: "H = Σ n_i p_i θ_i / D (liquidatable below 1)",
    inputs: [
      { name: "Prices", value: prices },
      { name: "Σ n p θ", value: fmtUsd(h !== null ? h * D : null) },
      { name: "D", value: fmtUsd(D) },
      { name: which, value: fmtNum(h, 3) },
    ],
    sources: [
      loan.protocol === "kamino"
        ? `Kamino obligation ${loan.id}`
        : `Jupiter Lend position ${loan.id}`,
      "@unfreeze/engine viewLoan",
    ],
    asOf: loan.readAt,
    note: prices === "oracle" ? undefined : ATTR,
  });

  // Probabilities.
  const sigmas: Record<string, number> = {};
  for (const a of stockAssets) sigmas[a] = DIST.meta.sigmaByStock[a] ?? DEFAULT_SIGMA;
  let probability: LoanView["probability"] = null;
  const haveAllShadows = stockAssets.every((a) => shadowMap[a]);
  if (stockAssets.length && haveAllShadows) {
    const sp: Record<string, string> = {};
    for (const a of stockAssets) sp[a] = shadowMap[a]!.price;
    const z = liquidationZ(el, sp, sigmas);
    const hT1 = hoursUntil(clock.t1, now);
    const hT2 = hoursUntil(clock.t2, now);
    const at = (h: number, cp: Checkpoint): ProbabilityResult => {
      const dist: ErrorDistribution = { buckets: DIST.checkpoints[cp].buckets };
      const hh = Math.max(0, h);
      if (z === -Infinity)
        return { ...probabilityBelow(-1e9, hh, dist), probability: 0, studentT: 0, zStar: null };
      if (z === Infinity)
        return { ...probabilityBelow(1e9, hh, dist), probability: 1, studentT: 1, zStar: null };
      return probabilityBelow(z, hh, dist);
    };
    const r1 = at(hT1, "T1");
    const r2raw = at(hT2, "T2");
    const t1passed = hT1 < 0;
    const r2: ProbabilityResult = {
      ...r2raw,
      probability: Math.max(t1passed ? 0 : r1.probability, r2raw.probability),
      studentT: Math.max(t1passed ? 0 : r1.studentT, r2raw.studentT),
    };
    probability = {
      t1: probView(r1, "T1", hT1, z, sigmas),
      t2: probView(r2, "T2", hT2, z, sigmas),
    };
  }

  // Cost if liquidated.
  const terms = LIQ_TERMS[loan.protocol];
  const biggest = [...collateral]
    .filter((c) => c.isStock && c.shadow !== null)
    .sort((a, b) => (b.valueShadow ?? 0) - (a.valueShadow ?? 0))[0];
  let cost: LoanView["cost"] = null;
  let expected: LoanView["expectedLoss"] = null;
  if (D > 0 && biggest && biggest.shadow) {
    const seizedUsd = D * Math.min(1, Number(terms.closeFactor)) * (1 + Number(terms.bonus));
    const shares = Math.min(biggest.amount, seizedUsd / biggest.shadow);
    const mint = loan.collateral.find((c) => c.symbol === biggest.symbol)?.mint ?? "";
    const q = quoteCost ? await sellQuote(loan, mint, shares, biggest.shadow) : null;
    const concession = q?.concession ?? 0;
    const lc = liquidationCost({
      debtUsd: String(D),
      closeFactor: terms.closeFactor,
      liquidationBonus: terms.bonus,
      concession: String(concession),
    });
    const total = lc.penaltyUsd.plus(lc.concessionUsd).toNumber();
    cost = {
      debtRepaidUsd: lc.debtRepaidUsd.toNumber(),
      penaltyUsd: lc.penaltyUsd.toNumber(),
      concessionUsd: lc.concessionUsd.toNumber(),
      totalUsd: total,
      shortfall: lc.shortfall,
      concession,
      concessionMethod: q ? "jupiter-quote" : "depth-model",
      prov: {
        label: "Cost if liquidated",
        formula:
          "repaid = D × close factor · seized = repaid × (1 + bonus)\n" +
          "penalty = repaid × bonus · concession = seized × c\ncost = penalty + concession",
        inputs: [
          { name: "D", value: fmtUsd(D) },
          { name: "Close factor", value: terms.closeFactor },
          { name: "Bonus / penalty", value: fmtPct(Number(terms.bonus), 1, false) },
          { name: "Repaid", value: fmtUsd(lc.debtRepaidUsd.toNumber()) },
          { name: "Penalty", value: fmtUsd(lc.penaltyUsd.toNumber()) },
          {
            name: "c (price concession)",
            value: q ? fmtPct(concession, 2, false) : "—",
            note: q
              ? `Jupiter quote: sell ${fmtNum(shares, 4)} ${biggest.symbol} vs shadow`
              : "No Jupiter quote: concession left out",
          },
          { name: "Concession", value: fmtUsd(lc.concessionUsd.toNumber()) },
          {
            name: "Shortfall (lender)",
            value: lc.shortfall ? fmtUsd(lc.shortfallUsd.toNumber()) : "none",
          },
        ],
        sources: ["Jupiter Swap API GET /swap/v2/build", terms.note],
        asOf: clock.now,
      },
    };
    if (probability) {
      const e1 = expectedLoss(probability.t1.passed ? 0 : probability.t1.p, lc).toNumber();
      const e2 = expectedLoss(probability.t2.p, lc).toNumber();
      expected = {
        t1: e1,
        t2: e2,
        prov: {
          label: "Expected loss",
          formula: "EL = P × (penalty + concession)",
          inputs: [
            { name: "P(T1)", value: fmtPct(probability.t1.p, 2, false) },
            { name: "P(by T2)", value: fmtPct(probability.t2.p, 2, false) },
            { name: "penalty + concession", value: fmtUsd(total) },
            { name: "EL at T1", value: fmtUsd(e1) },
            { name: "EL by T2", value: fmtUsd(e2) },
          ],
          sources: ["@unfreeze/engine expectedLoss"],
          asOf: clock.now,
        },
      };
    }
  }

  // Fixes sized at the conservative shadow price (target health 1.25).
  const lowPrices: Record<string, string> = {};
  for (const a of stockAssets) if (shadowMap[a]) lowPrices[a] = shadowMap[a]!.bandLow;
  let fixes: FixQuote[] = [];
  let cheapestFix: LoanView["cheapestFix"] = null;
  if (D > 0 && stockAssets.length) {
    const fr = sizeFixes({
      loan: el,
      prices: lowPrices,
      networkFeeUsd: "0.01",
      swapCost: cost ? String(Math.max(0.003, cost.concession)) : "0.003",
      flashFee: loan.protocol === "kamino" ? "0.001" : "0",
    });
    fixes = fr.options.map((o) => ({
      kind: o.kind,
      feasible: o.feasible,
      amountUsd: o.amountUsd.toNumber(),
      amountToken: num(o.amountToken),
      // Stock options name the token the wallet holds (TSLAx), not the underlying (TSLA).
      asset:
        o.kind === "repay-from-wallet"
          ? o.asset
          : (loan.collateral.find((c) => c.isStock && symbolToAsset(c.symbol) === o.asset)
              ?.symbol ?? o.asset),
      costUsd: o.costUsd.toNumber(),
      healthAfter: num(o.healthAfter),
      reason: o.reason,
    }));
    const feas = fixes.filter((f) => f.feasible && f.costUsd !== null);
    const best = feas.sort((a, b) => (a.costUsd ?? 0) - (b.costUsd ?? 0))[0];
    if (best) cheapestFix = { kind: best.kind, costUsd: best.costUsd ?? 0 };
  }

  // The act-when rule.
  const bindingCheckpoint: Checkpoint = loan.protocol === "kamino" ? "T2" : "T1";
  let act: LoanView["act"];
  const el2 = expected?.t2 ?? null;
  const fixNeeded = fixes.some((f) => f.kind === "repay-from-wallet" && (f.amountUsd ?? 0) > 0);
  if (lowConfidence) {
    act = {
      verdict: "no-advice",
      text: "Shadow price is grade C or missing for a collateral stock, so Unfreeze gives no advice on this loan.",
      prov: {
        label: "Act when",
        formula: "Grade C never drives a recommendation",
        inputs: [],
        sources: [],
      },
    };
  } else if (el2 === null) {
    act = {
      verdict: "no-advice",
      text: "Not enough inputs to compare expected loss with the cheapest fix.",
      prov: {
        label: "Act when",
        formula: "act when expected loss > cheapest fix cost",
        inputs: [],
        sources: [],
      },
    };
  } else {
    const go =
      fixNeeded && shouldAct(String(el2), cheapestFix ? String(cheapestFix.costUsd) : null);
    act = {
      verdict: go ? "act" : "wait",
      text: go
        ? `Act: expected loss by T2 ${fmtUsd(el2)} is more than the cheapest fix ${fmtUsd(cheapestFix!.costUsd)}.`
        : fixNeeded
          ? `Wait: expected loss by T2 ${fmtUsd(el2)} is not more than the cheapest fix ${fmtUsd(cheapestFix?.costUsd ?? null)}.`
          : `No fix needed: health at the conservative shadow price is already above the 1.25 target.`,
      prov: {
        label: "Act when",
        formula: "act when expected loss (by T2) > cost of the cheapest fix",
        inputs: [
          { name: "Expected loss by T2", value: fmtUsd(el2) },
          {
            name: "Cheapest fix",
            value: cheapestFix ? `${fmtUsd(cheapestFix.costUsd)} (${cheapestFix.kind})` : "—",
          },
          { name: "Target health", value: "1.25 at the band low" },
        ],
        sources: ["@unfreeze/engine shouldAct, sizeFixes"],
        asOf: clock.now,
        note: "Measures risk, not financial advice.",
      },
    };
  }

  return {
    id: loan.id,
    protocol: loan.protocol,
    market: loan.market,
    marketName: loan.marketName,
    owner: loan.owner,
    collateral,
    debt,
    debtUsd: D,
    collateralUsd: num(v.collateralUsdOracle) ?? 0,
    health: { now: hNow, shadow: hSh, conservative: hCons },
    lowConfidence,
    probability,
    cost,
    expectedLoss: expected,
    fixes,
    cheapestFix,
    act,
    bindingCheckpoint,
    prov: {
      healthNow: healthProv("Health now", "H (oracle)", hNow, "oracle"),
      healthShadow: healthProv("Health at shadow", "H (shadow)", hSh, "stocks at the shadow price"),
      healthConservative: healthProv(
        "Health, conservative",
        "H (band low)",
        hCons,
        "stocks at the band low",
      ),
      debt: {
        label: "Debt",
        formula: "D = Σ amount × price × borrow factor",
        inputs: debt.map((d) => ({ name: d.symbol, value: fmtUsd(d.valueUsd) })),
        sources: [
          loan.protocol === "kamino"
            ? `Kamino obligation ${loan.id}`
            : `Jupiter Lend position ${loan.id}`,
        ],
        asOf: loan.readAt,
      },
      collateral: {
        label: "Collateral at oracle",
        formula: "Σ n_i p_i (oracle prices)",
        inputs: collateral.map((c) => ({ name: c.symbol, value: fmtUsd(c.valueOracle) })),
        sources: [
          loan.protocol === "kamino"
            ? `Kamino obligation ${loan.id}`
            : `Jupiter Lend position ${loan.id}`,
        ],
        asOf: loan.readAt,
      },
    },
  };
}

/** Shadows for the stocks a set of loans holds. */
export async function shadowsFor(
  assets: string[],
  now: Date,
): Promise<Map<string, AssetShadow | null>> {
  const latest = await recorder.latest().catch(() => []);
  const out = new Map<string, AssetShadow | null>();
  const nowSec = Math.floor(now.getTime() / 1000);
  await Promise.all(
    assets.map(async (a) => {
      const l = latest.find((x) => x.asset === a);
      try {
        const q = await recorder.quotes(a);
        out.set(a, assetShadow(q.rows, q.minute, l, nowSec));
      } catch {
        out.set(a, l ? assetShadow([], null, l, nowSec) : null);
      }
    }),
  );
  return out;
}

/** True on the Cloudflare build, which has no lending SDKs to read loans from chain. */
const NO_CHAIN_READ = process.env.NEXT_PUBLIC_UNFREEZE_HOST === "cloudflare";

export async function readWalletLoans(
  wallet: string,
): Promise<{ loans: Loan[]; errors: string[]; snapshot?: string | null }> {
  if (NO_CHAIN_READ) {
    const { reads } = await oracleReadings();
    const r = await recorderWalletLoans(wallet, reads);
    return { loans: r.loans, errors: [], snapshot: r.minute };
  }
  const key = `loans:${wallet}`;
  const r = await cached(key, 60_000, async () => {
    const lending = await import("@unfreeze/lending");
    const [k, j] = await Promise.allSettled([
      withTimeout(
        lending.getKaminoWalletLoans(wallet).catch(async (e: unknown) => {
          // Public RPC rate limits come in bursts: one retry after a pause.
          if (!/429|Too Many|8100002/i.test(String((e as Error)?.message ?? e))) throw e;
          await new Promise((r) => setTimeout(r, 3_000));
          return lending.getKaminoWalletLoans(wallet);
        }),
        50_000,
        "Kamino read",
      ),
      withTimeout(lending.getJupiterWalletLoans(wallet), 25_000, "Jupiter Lend read"),
    ]);
    const errors: string[] = [];
    const loans: Loan[] = [];
    if (k.status === "fulfilled") loans.push(...k.value);
    else
      errors.push(
        /429|Too Many|8100002/i.test(String(k.reason))
          ? "Kamino: the Solana RPC is rate-limiting reads; try again in a minute"
          : `Kamino: ${k.reason instanceof Error ? k.reason.message.slice(0, 160) : String(k.reason)}`,
      );
    if (j.status === "fulfilled") loans.push(...j.value);
    else
      errors.push(
        `Jupiter Lend: ${j.reason instanceof Error ? j.reason.message : String(j.reason)}`,
      );
    if (loans.length === 0 && errors.length === 2) throw new Error(errors.join("; "));
    return { loans, errors };
  });
  // A partial read is not kept: the next request tries again.
  if (r.errors.length) invalidate(key);
  return r;
}

export async function buildLivePositions(wallet: string, now = new Date()): Promise<PositionData> {
  const clock = clockAt(now);
  const { loans, errors, snapshot } = await readWalletLoans(wallet);
  const withDebt = loans.filter((l) => l.hasStockCollateral && Number(l.debtValueUsd) > 0);
  const assets = [
    ...new Set(
      withDebt.flatMap((l) =>
        l.collateral.filter((c) => c.isStock).map((c) => symbolToAsset(c.symbol) ?? c.symbol),
      ),
    ),
  ];
  const [shadows, oracle] = await Promise.all([shadowsFor(assets, now), oracleReadings()]);
  const views = await Promise.all(
    withDebt.map((l) => buildLoanView(l, shadows, oracle.reads, clock, true)),
  );
  views.sort((a, b) => (a.health.shadow ?? 99) - (b.health.shadow ?? 99));
  return {
    mode: "live",
    clock,
    wallet,
    loans: views,
    skipped: loans.length - withDebt.length,
    errors,
    notice: NO_CHAIN_READ
      ? `Kamino loans from the Unfreeze recorder's snapshot${snapshot ? ` of ${snapshot.slice(11, 16)} UTC` : ""} (every open loan, revalued every 10 min), not a direct chain read; shares are value over the oracle price, and each leg carries the loan's own liquidation limit. Jupiter Lend positions and fix transactions need the full server.`
      : null,
    readAt: now.toISOString(),
  };
}
