import "server-only";
import { dec, sizeFixes, viewLoan, type Dec, type Loan as EngineLoan } from "@unfreeze/engine";
import type { Loan } from "@unfreeze/lending";
import { invalidate } from "@/lib/desk/cache";
import { loadPositions } from "@/lib/desk/load";
import { readWalletLoans } from "@/lib/desk/position";
import type { DataMode, LoanView } from "@/lib/desk/types";
import { fmtNum, fmtUsd } from "@/lib/format";
import type { Provenance } from "@/lib/provenance";
import { FIX_KINDS, type FixBuildResult, type FixKind, type FixPlan, type FixPlanOption } from "./types";

export const TARGET_MIN = 1.05;
export const TARGET_MAX = 3;
export const DEFAULT_TARGET = 1.25;
const NETWORK_FEE_USD = "0.01";

export function parseTarget(v: string | null | undefined): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_TARGET;
  return Math.min(TARGET_MAX, Math.max(TARGET_MIN, Math.round(n * 100) / 100));
}

const num = (d: Dec | null | undefined) => (d ? d.toNumber() : null);
const legKey = (c: LoanView["collateral"][number]) => (c.isStock && c.asset ? c.asset : `${c.symbol}#`);

/**
 * The engine loan behind a LoanView (works for live and demo). Debt price is value / amount; the
 * borrow factor is what makes Σ value equal the risk-weighted debt D the view reports.
 */
export function engineLoanFromView(v: LoanView): EngineLoan {
  const rawDebt = v.debt.reduce((s, d) => s + d.valueUsd, 0);
  const bf = rawDebt > 0 && v.debtUsd > 0 ? v.debtUsd / rawDebt : 1;
  return {
    id: v.id,
    owner: v.owner,
    market: v.market,
    collateral: v.collateral.map((c) => ({
      asset: legKey(c),
      amount: String(c.amount),
      oraclePrice: String(c.oracle ?? 0),
      liquidationThreshold: String(c.threshold ?? 0),
      isStock: c.isStock,
    })),
    debt: v.debt.map((d) => ({
      asset: d.symbol,
      amount: String(d.amount),
      price: d.amount > 0 ? String(d.valueUsd / d.amount) : "1",
      borrowFactor: String(bf),
    })),
  };
}

function shadowMap(v: LoanView): Record<string, { price: string; bandLow: string }> {
  const m: Record<string, { price: string; bandLow: string }> = {};
  for (const c of v.collateral)
    if (c.isStock && c.asset && c.shadow !== null && c.band) m[c.asset] = { price: String(c.shadow), bandLow: String(c.band[0]) };
  return m;
}

function healthsOf(el: EngineLoan, sm: Record<string, { price: string; bandLow: string }>) {
  const v = viewLoan(el, sm);
  return { now: num(v.healthNow), shadow: num(v.healthShadow), conservative: num(v.healthConservative) };
}

/** A copy of the loan with one change applied. */
function applyChange(
  el: EngineLoan,
  change: { repayTokens?: Dec; addShares?: { asset: string; n: Dec }; sellShares?: { asset: string; n: Dec } },
): EngineLoan {
  const out: EngineLoan = { ...el, collateral: el.collateral.map((c) => ({ ...c })), debt: el.debt.map((d) => ({ ...d })) };
  if (change.repayTokens && out.debt[0]) {
    const d = out.debt[0];
    d.amount = String(Math.max(0, dec(d.amount).minus(change.repayTokens).toNumber()));
  }
  for (const ch of [change.addShares, change.sellShares]) {
    if (!ch) continue;
    const leg = out.collateral.find((c) => c.asset === ch.asset);
    if (!leg) continue;
    const sign = ch === change.addShares ? 1 : -1;
    leg.amount = String(Math.max(0, dec(leg.amount).plus(ch.n.mul(sign)).toNumber()));
  }
  return out;
}

/** Size the three fixes for one loan at the target health and restate the loan after each. */
export function planFromView(v: LoanView, target: number, mode: DataMode, wallet: string, readAt: string): FixPlan {
  const el = engineLoanFromView(v);
  const sm = shadowMap(v);
  const useShadow = !v.lowConfidence && Object.keys(sm).length > 0;
  const prices: Record<string, string> = {};
  if (useShadow) for (const [k, s] of Object.entries(sm)) prices[k] = s.bandLow;
  const swapCost = v.cost ? Math.max(0.003, v.cost.concession) : 0.003;
  const flashFee = v.protocol === "kamino" ? 0.001 : 0;
  const r = sizeFixes({
    loan: el,
    prices,
    targetHealth: String(target),
    networkFeeUsd: NETWORK_FEE_USD,
    swapCost: String(swapCost),
    flashFee: String(flashFee),
  });
  const D = num(r.debtUsd) ?? 0;
  const A = num(r.weightedCollateralUsd) ?? 0;
  const basisText = useShadow ? "stocks at the band low (conservative shadow)" : "oracle prices (shadow is grade C or missing)";
  const debt0 = el.debt[0];
  const debtPrice = debt0 ? Number(debt0.price) : 1;
  const needed = r.healthBefore === null ? false : r.healthBefore.lt(dec(target));

  const options: FixPlanOption[] = r.options.map((o) => {
    let after = { now: null as number | null, shadow: null as number | null, conservative: null as number | null };
    let repayToken: number | null = null;
    const c = swapCost + flashFee;
    if (o.feasible && o.amountToken) {
      if (o.kind === "repay-from-wallet") after = healthsOf(applyChange(el, { repayTokens: o.amountToken }), sm);
      if (o.kind === "add-collateral") after = healthsOf(applyChange(el, { addShares: { asset: o.asset, n: o.amountToken } }), sm);
      if (o.kind === "repay-with-collateral") {
        const proceedsTokens = o.amountUsd.mul(1 - c).div(dec(debtPrice));
        repayToken = proceedsTokens.toNumber();
        after = healthsOf(
          applyChange(el, { repayTokens: proceedsTokens, sellShares: { asset: o.asset, n: o.amountToken } }),
          sm,
        );
      }
    } else {
      after = healthsOf(el, sm);
    }
    const unit = o.kind === "repay-from-wallet" ? o.asset : stockSymbol(v, o.asset);
    const formula =
      o.kind === "repay-from-wallet"
        ? "x = D − A / H_t (debt repaid)"
        : o.kind === "add-collateral"
          ? "y = (H_t × D − A) / θ_add (USD of stock added)"
          : "s = (H_t × D − A) / (H_t × (1 − c) − θ_sell) (USD of stock sold)";
    const amount: Provenance = {
      label: `${labelOf(o.kind)}: amount`,
      formula,
      inputs: [
        { name: "H_t (target)", value: target.toFixed(2) },
        { name: "D (risk-weighted debt)", value: fmtUsd(D) },
        { name: "A (Σ n p θ)", value: fmtUsd(A), note: basisText },
        ...(o.kind === "repay-with-collateral"
          ? [{ name: "c (swap cost + flash fee)", value: `${(c * 100).toFixed(2)}%` }]
          : []),
        { name: "Amount", value: o.amountToken ? `${fmtNum(o.amountToken.toNumber(), 4)} ${unit}` : "—" },
        { name: "USD", value: fmtUsd(o.amountUsd.toNumber()) },
      ],
      sources: ["@unfreeze/engine sizeFixes", `${v.marketName} loan ${v.id}`],
      asOf: readAt,
      note: o.reason,
    };
    const cost: Provenance = {
      label: `${labelOf(o.kind)}: cost`,
      formula:
        o.kind === "repay-with-collateral" ? "cost = s × c + network fee" : "cost = network fee (about $0.01 at current SOL)",
      inputs: [
        { name: "Network fee", value: `$${NETWORK_FEE_USD}` },
        ...(o.kind === "repay-with-collateral"
          ? [
              { name: "Swap cost", value: `${(swapCost * 100).toFixed(2)}%`, note: v.cost?.concessionMethod === "jupiter-quote" ? "from a live Jupiter quote" : "floor 0.30%" },
              { name: "Flash fee", value: `${(flashFee * 100).toFixed(2)}%` },
            ]
          : []),
        { name: "Cost", value: fmtUsd(o.costUsd.toNumber()) },
      ],
      sources: ["@unfreeze/engine sizeFixes"],
      asOf: readAt,
    };
    const afterProv: Provenance = {
      label: `${labelOf(o.kind)}: health after`,
      formula: "H = Σ n_i p_i θ_i / D, recomputed with the change applied",
      inputs: [
        { name: "At oracle", value: fmtNum(after.now, 3) },
        { name: "At shadow", value: fmtNum(after.shadow, 3) },
        { name: "At band low", value: fmtNum(after.conservative, 3) },
      ],
      sources: ["@unfreeze/engine viewLoan"],
      asOf: readAt,
      note: "Data by CoinGecko API (shadow price)",
    };
    return {
      kind: o.kind,
      feasible: o.feasible,
      reason: o.reason ?? null,
      asset: unit,
      amountToken: num(o.amountToken),
      amountUsd: o.amountUsd.toNumber(),
      repayToken,
      costUsd: o.costUsd.toNumber(),
      after,
      prov: { amount, cost, after: afterProv },
    };
  });
  const order = (k: FixKind) => FIX_KINDS.indexOf(k);
  options.sort((a, b) => order(a.kind) - order(b.kind));
  const waiting = v.expectedLoss ? (v.bindingCheckpoint === "T1" ? v.expectedLoss.t1 : v.expectedLoss.t2) : null;
  return {
    mode,
    wallet,
    loan: v,
    target,
    sizingBasis: useShadow ? "band-low" : "oracle",
    needed,
    options,
    waitingLossUsd: waiting,
    notice: useShadow
      ? null
      : "The shadow price is grade C or missing for a collateral stock, so the fix is sized at the oracle price. Unfreeze gives no advice on this loan.",
    readAt,
  };
}

function labelOf(k: FixKind) {
  return k === "repay-from-wallet" ? "Repay from wallet" : k === "add-collateral" ? "Add collateral" : "Repay with collateral";
}

function stockSymbol(v: LoanView, asset: string) {
  return v.collateral.find((c) => legKey(c) === asset)?.symbol ?? asset;
}

export type PlanResult = { ok: true; plan: FixPlan } | { ok: false; status: number; error: string };

/** Load the loan in the asked mode and size the fixes. `fresh` drops the cached chain read first. */
export async function loadFixPlan(
  wallet: string,
  loanId: string,
  target: number,
  mode: DataMode,
  fresh = false,
): Promise<PlanResult> {
  if (fresh && mode === "live") invalidate(`loans:${wallet}`);
  const r = await loadPositions(wallet, mode);
  if (!r.ok) return r;
  const loan = loanId ? r.data.loans.find((l) => l.id === loanId) : r.data.loans[0];
  if (!loan)
    return {
      ok: false,
      status: 404,
      error: loanId ? "This wallet has no open stock-backed loan with that id (it may be repaid)." : "This wallet has no stock-backed loan.",
    };
  const plan = planFromView(loan, target, r.data.mode, r.data.wallet, r.data.readAt);
  if (r.data.notice) plan.notice = [r.data.notice, plan.notice].filter(Boolean).join(" ");
  return { ok: true, plan };
}

// -- building -------------------------------------------------------------------------------

const PROGRAM_NAMES: Record<string, string> = {
  KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD: "Kamino Lend",
  jupr81YtYssSyPt8jbnGuiWon5f6x9TcDEFxYe3Bdzi: "Jupiter Lend vaults",
  jup3YeL8QhtSx1e253b2FDvsMNC87fDrgQZivbrndc9: "Jupiter Lend liquidity",
  jupgfSgfuAXv4B6R2Uxu85Z1qdzgju79s6MfZekN6XS: "Jupiter Lend flashloan",
  JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4: "Jupiter Swap",
  ComputeBudget111111111111111111111111111111: "Compute Budget",
  "11111111111111111111111111111111": "System",
  TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA: "SPL Token",
  TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb: "Token-2022",
  ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL: "Associated Token",
  Sysvar1nstructions1111111111111111111111111: "Instructions sysvar",
};

async function describeTx(txBase64: string): Promise<{ programs: { id: string; name: string }[]; feePayer: string; instructions: number }> {
  const { VersionedTransaction } = await import("@solana/web3.js");
  const tx = VersionedTransaction.deserialize(Buffer.from(txBase64, "base64"));
  const keys = tx.message.staticAccountKeys.map((k) => k.toBase58());
  const ixs = tx.message.compiledInstructions;
  const ids = [...new Set(ixs.map((i) => keys[i.programIdIndex] ?? "lookup-table"))];
  return {
    programs: ids.map((id) => ({ id, name: PROGRAM_NAMES[id] ?? "Program" })),
    feePayer: keys[0] ?? "",
    instructions: ixs.length,
  };
}

function ceilTo(n: number, dp: number): string {
  const f = 10 ** dp;
  return (Math.ceil(n * f - 1e-9) / f).toFixed(dp);
}

/** Builds and simulates one fix on mainnet for the loan owner. Never signs. */
export async function buildFixTx(
  wallet: string,
  loanId: string,
  kind: FixKind,
  target: number,
): Promise<{ ok: true; result: FixBuildResult } | { ok: false; status: number; error: string }> {
  const planR = await loadFixPlan(wallet, loanId, target, "live");
  if (!planR.ok) return planR;
  const plan = planR.plan;
  if (plan.mode !== "live") return { ok: false, status: 409, error: "Live data is unavailable, so no transaction can be built now." };
  const opt = plan.options.find((o) => o.kind === kind);
  if (!opt) return { ok: false, status: 400, error: "Unknown fix." };
  if (!opt.feasible) return { ok: false, status: 422, error: opt.reason ?? "This fix cannot reach the target." };
  if (!opt.amountToken || opt.amountToken <= 0)
    return { ok: false, status: 422, error: `Health is already at or above ${target.toFixed(2)} at the conservative shadow price: nothing to fix.` };

  const { loans } = await readWalletLoans(wallet);
  const loan: Loan | undefined = loans.find((l) => l.id === plan.loan.id);
  if (!loan) return { ok: false, status: 404, error: "The loan could not be re-read from chain." };
  const { buildFix, FixError } = await import("@unfreeze/lending");
  const stockLeg = loan.collateral.find((c) => c.symbol === opt.asset) ?? loan.collateral.find((c) => c.isStock);
  const debt = [...loan.debt].sort((a, b) => Number(b.valueUsd) - Number(a.valueUsd))[0];
  const viewLeg = plan.loan.collateral.find((c) => c.symbol === stockLeg?.symbol);
  const grade = viewLeg?.grade;
  const shadowPricePerShare = viewLeg?.shadow && (grade === "A" || grade === "B") ? String(viewLeg.shadow) : undefined;

  const input: FixBuildResult["input"] = {};
  if (kind === "repay-from-wallet") input.repayAmount = ceilTo(opt.amountToken, Math.min(6, debt?.decimals ?? 6));
  if (kind === "repay-with-collateral") input.repayAmount = ceilTo(opt.repayToken ?? 0, Math.min(6, debt?.decimals ?? 6));
  if (kind === "add-collateral" && stockLeg) {
    // Shares to protocol units: divide by the Scaled UI multiplier.
    const units = dec(String(opt.amountToken)).div(dec(stockLeg.multiplier || "1"));
    input.addCollateralAmount = units.toDecimalPlaces(Math.min(9, stockLeg.decimals), 0 /* ROUND_UP */).toFixed();
  }
  const builtAt = new Date().toISOString();
  try {
    const b = await buildFix(loan, kind, {
      ...input,
      debtMint: debt?.mint,
      collateralMint: stockLeg?.mint,
      shadowPricePerShare,
    });
    const d = await describeTx(b.txBase64);
    const debtDec = debt?.decimals ?? 6;
    const collDec = stockLeg?.decimals ?? 8;
    return {
      ok: true,
      result: {
        kind,
        ok: b.simulation.ok,
        txBase64: b.txBase64,
        sizeBytes: b.sizeBytes,
        blockhash: b.blockhash,
        lastValidBlockHeight: b.lastValidBlockHeight,
        simulation: {
          ok: b.simulation.ok,
          message: b.simulation.message,
          unitsConsumed: b.simulation.unitsConsumed,
          logs: b.simulation.logs.slice(-40),
        },
        guards: b.guards.map((g) => ({ name: g.name, ok: g.ok, detail: g.detail })),
        quote: b.quote
          ? {
              inAmount: `${fmtNum(Number(b.quote.inAmountRaw) / 10 ** collDec, 6)} ${stockLeg?.symbol ?? ""}`,
              outAmount: `${fmtNum(Number(b.quote.outAmountRaw) / 10 ** debtDec, 2)} ${debt?.symbol ?? ""}`,
              minOutAmount: `${fmtNum(Number(b.quote.minOutAmountRaw) / 10 ** debtDec, 2)} ${debt?.symbol ?? ""}`,
              priceImpact: b.quote.priceImpact,
              route: b.quote.route,
              quotedAt: b.quote.quotedAt,
            }
          : undefined,
        programs: d.programs,
        feePayer: d.feePayer,
        instructions: d.instructions,
        summary: b.summary,
        input,
        builtAt,
      },
    };
  } catch (e) {
    const raw = e instanceof Error ? e.message : String(e);
    const ctx = (e as { context?: { statusCode?: unknown } })?.context;
    const rateLimited = ctx?.statusCode === 429 || /429|Too Many|8100002/i.test(raw);
    const msg =
      e instanceof FixError
        ? e.message
        : rateLimited
          ? "Could not build this fix: the Solana RPC is rate-limiting reads; try again in a minute."
          : `Could not build this fix: ${raw}`;
    return { ok: true, result: { kind, ok: false, error: msg, input, builtAt } };
  }
}

/** Polls a mainnet signature until confirmed or failed. */
export async function confirmSignature(signature: string): Promise<{ status: "confirmed" | "failed" | "pending"; err?: string; slot?: number }> {
  const url = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "getSignatureStatuses",
      params: [[signature], { searchTransactionHistory: true }],
    }),
    cache: "no-store",
  });
  const j = (await res.json()) as {
    result?: { value: ({ err: unknown; confirmationStatus?: string; slot: number } | null)[] };
    error?: { message: string };
  };
  if (j.error) throw new Error(j.error.message);
  const st = j.result?.value[0];
  if (!st) return { status: "pending" };
  if (st.err) return { status: "failed", err: JSON.stringify(st.err), slot: st.slot };
  if (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized") return { status: "confirmed", slot: st.slot };
  return { status: "pending", slot: st.slot };
}
