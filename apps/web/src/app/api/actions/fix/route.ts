import type { NextRequest } from "next/server";
import {
  ACTIONS_CORS_HEADERS,
  actionError,
  actionJson,
  isPubkey,
  type ActionGetResponse,
  type ActionPostResponse,
  type LinkedAction,
} from "@/lib/actions/blink";
import { loadPositions } from "@/lib/desk/load";
import { shortAddr } from "@/lib/desk/text";
import { buildFixTx, loadFixPlan, parseTarget } from "@/lib/fix/server";
import { FIX_KINDS, FIX_TEXT, type FixKind, type FixPlan } from "@/lib/fix/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Blink clients wait a few seconds for metadata: past this the generic card is returned. */
const GET_BUDGET_MS = 9_000;
/** RPC transport failures (Solana kit 8100002, HTTP 429, resets, timeouts): worth one retry. */
const TRANSIENT = /8100002|\b429\b|Too Many Requests|fetch failed|ECONNRESET|ETIMEDOUT|timed out/i;

const f2 = (n: number | null | undefined) => (n === null || n === undefined || !Number.isFinite(n) ? "–" : n.toFixed(2));
const amt = (n: number | null, dp = 4) => (n === null ? "" : n.toLocaleString("en-US", { maximumFractionDigits: n >= 100 ? 2 : dp }));

function params(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  return {
    wallet: (q.get("wallet") ?? "").trim(),
    loan: (q.get("loan") ?? "").trim(),
    target: parseTarget(q.get("target")),
    kind: q.get("kind") as FixKind | null,
  };
}

function href(base: string, p: { wallet: string; loan: string; target: number }, kind: FixKind) {
  const q = new URLSearchParams();
  if (p.wallet) q.set("wallet", p.wallet);
  if (p.loan) q.set("loan", p.loan);
  q.set("target", p.target.toFixed(2));
  q.set("kind", kind);
  return `${base}/api/actions/fix?${q}`;
}

function optionLabel(kind: FixKind, plan: FixPlan): string | null {
  const o = plan.options.find((x) => x.kind === kind);
  if (!o || !o.feasible || !o.amountToken || o.amountToken <= 0) return null;
  if (kind === "repay-from-wallet") return `Repay ${amt(o.amountToken, 2)} ${o.asset}`;
  if (kind === "add-collateral") return `Add ${amt(o.amountToken)} ${o.asset}`;
  return `Sell ${amt(o.amountToken)} ${o.asset}, repay`;
}

function genericCard(origin: string, p: ReturnType<typeof params>, note?: string): ActionGetResponse {
  return {
    type: "action",
    icon: `${origin}/api/actions/fix/icon`,
    title: "Unfreeze · fix a stock-backed loan before the unfreeze",
    description: [
      p.wallet
        ? `Loan of ${shortAddr(p.wallet)} on Kamino or Jupiter Lend.`
        : "Your riskiest stock-backed loan on Kamino or Jupiter Lend (the connected wallet).",
      `Each button builds the smallest fix that lifts health to ${p.target.toFixed(2)} at the conservative CoinGecko shadow price, simulated on mainnet before your wallet signs.`,
      note,
    ]
      .filter(Boolean)
      .join(" "),
    label: "Fix",
    links: {
      actions: FIX_KINDS.map((k) => ({ type: "transaction", label: FIX_TEXT[k].label, href: href(origin, p, k) })),
    },
  };
}

/** GET: the Blink card for one loan, with one button per feasible fix sized from live data. */
export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin;
  const p = params(req);
  if (p.wallet && !isPubkey(p.wallet)) return actionError("wallet is not a Solana address.");
  if (!p.wallet) return actionJson(genericCard(origin, p));
  const timeout = new Promise<null>((r) => setTimeout(() => r(null), GET_BUDGET_MS));
  const r = await Promise.race([loadFixPlan(p.wallet, p.loan, p.target, "live").catch(() => null), timeout]);
  if (!r) return actionJson(genericCard(origin, p, "Live numbers are still loading; the fix is sized when you press a button."));
  if (!r.ok) return actionJson({ ...genericCard(origin, p), disabled: true, label: "No loan", error: { message: r.error } });
  const plan = r.plan;
  const l = plan.loan;
  const stocks = l.collateral.filter((c) => c.isStock).map((c) => c.symbol).join(" + ") || "Stock";
  const pT = l.probability ? Math.max(l.probability.t1.p, l.probability.t2.p) : null;
  const lead = plan.notice && plan.mode !== "live" ? `${plan.notice} ` : "";
  const icon = new URL(`${origin}/api/actions/fix/icon`);
  icon.searchParams.set("s", stocks);
  icon.searchParams.set("m", l.marketName);
  icon.searchParams.set("h", f2(l.health.shadow));
  icon.searchParams.set("o", f2(l.health.now));
  icon.searchParams.set("t", plan.target.toFixed(2));
  const pp = { ...p, loan: l.id };
  const actions: LinkedAction[] = FIX_KINDS.flatMap((k) => {
    const label = optionLabel(k, plan);
    return label ? [{ type: "transaction" as const, label, href: href(origin, pp, k) }] : [];
  });
  const base = {
    type: "action" as const,
    icon: icon.toString(),
    title: `Fix the ${stocks} loan on ${l.marketName}`,
    description: `${lead}Health ${f2(l.health.shadow)} at the CoinGecko shadow price, ${f2(l.health.conservative)} at the band low, while the frozen oracle still says ${f2(l.health.now)}.${
      pT !== null ? ` Odds of liquidation by ${l.bindingCheckpoint}: ${(pT * 100).toFixed(1)}%.` : ""
    } Each fix lifts health to ${plan.target.toFixed(2)} at the band low and is simulated on mainnet before you sign. Only the owner ${shortAddr(l.owner)} can sign. Not financial advice.`,
  };
  if (!plan.needed || !actions.length)
    return actionJson({
      ...base,
      label: plan.needed ? "No fix fits" : "Nothing to fix",
      disabled: true,
      description: plan.needed
        ? `${base.description} No fix can reach the target from this wallet.`
        : `Health ${f2(l.health.conservative)} at the band low is already above ${plan.target.toFixed(2)}: nothing to fix.`,
    } satisfies ActionGetResponse);
  return actionJson({ ...base, label: "Fix", links: { actions } } satisfies ActionGetResponse);
}

/** POST {account}: builds and simulates the chosen fix for the signer. The server never signs. */
export async function POST(req: NextRequest) {
  const origin = req.nextUrl.origin;
  const p = params(req);
  const body = (await req.json().catch(() => null)) as { account?: string } | null;
  const account = (body?.account ?? "").trim();
  if (!isPubkey(account)) return actionError("account must be the signer's Solana address.");
  if (!p.kind || !FIX_KINDS.includes(p.kind)) return actionError("kind must be repay-from-wallet, repay-with-collateral or add-collateral.");
  if (p.wallet && p.wallet !== account)
    return actionError(`This fix is for the loan owner ${shortAddr(p.wallet)}. Connect that wallet to sign it.`, 403);
  let loan = p.loan;
  if (!loan) {
    const pos = await loadPositions(account, "live");
    if (!pos.ok) return actionError(pos.error, pos.status);
    if (pos.data.mode !== "live") return actionError("Live data is unavailable, so no transaction can be built now.", 503);
    const riskiest = [...pos.data.loans].sort((a, b) => (a.health.conservative ?? 9) - (b.health.conservative ?? 9))[0];
    if (!riskiest) return actionError("This wallet has no stock-backed loan on Kamino or Jupiter Lend.", 404);
    loan = riskiest.id;
  }
  let r = await buildFixTx(account, loan, p.kind, p.target);
  // The public mainnet RPC rate-limits now and then: retry a transport error once before refusing.
  if (r.ok && !r.result.ok && TRANSIENT.test(r.result.error ?? "")) r = await buildFixTx(account, loan, p.kind, p.target);
  if (!r.ok) return actionError(r.error, r.status);
  const b = r.result;
  if (!b.ok || !b.txBase64) {
    const msg = TRANSIENT.test(b.error ?? "")
      ? "The Solana RPC is busy right now. Press the button again in a few seconds."
      : (b.error ?? `Simulation failed: ${b.simulation?.message ?? "unknown error"}`);
    return actionError(msg, TRANSIENT.test(b.error ?? "") ? 503 : 422);
  }
  const failedGuard = b.guards?.find((g) => !g.ok);
  if (failedGuard) return actionError(`Refused by the ${failedGuard.name} guard: ${failedGuard.detail}`, 422);
  const res: ActionPostResponse = {
    type: "transaction",
    transaction: b.txBase64,
    message: `${b.summary ?? FIX_TEXT[p.kind].label}. Simulated on mainnet: ${b.simulation?.message ?? "ok"}.`,
    links: {
      next: {
        type: "inline",
        action: {
          type: "completed",
          icon: `${origin}/api/actions/fix/icon?t=${p.target.toFixed(2)}&done=1`,
          title: "Fix sent",
          description: `Your wallet sent the ${FIX_TEXT[p.kind].label.toLowerCase()} transaction. Open ${origin}/app/position?wallet=${account} to see the loan re-read from chain.`,
          label: "Done",
        },
      },
    },
  };
  return actionJson(res);
}

export const OPTIONS = () => new Response(null, { headers: ACTIONS_CORS_HEADERS });
