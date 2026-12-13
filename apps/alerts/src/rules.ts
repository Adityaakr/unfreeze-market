/**
 * Pure alert logic: which number a rule watches, when it fires, when it re-arms, and what the
 * message says. No I/O, so every rule decision is unit-tested.
 */

export type Metric = "health_shadow" | "health_conservative" | "p_liq";

export const METRICS: Record<Metric, { label: string; short: string; dir: "below" | "above"; min: number; max: number }> = {
  health_shadow: { label: "Projected health at the shadow price", short: "health at shadow", dir: "below", min: 1, max: 3 },
  health_conservative: {
    label: "Projected health at the band low (conservative shadow)",
    short: "health at band low",
    dir: "below",
    min: 1,
    max: 3,
  },
  p_liq: { label: "Odds of liquidation by the binding checkpoint", short: "P(liquidation)", dir: "above", min: 0.001, max: 0.99 },
};

/** Re-arm margin: a fired rule re-arms only once the value is this far back on the safe side. */
export const REARM_MARGIN: Record<Metric, number> = { health_shadow: 0.02, health_conservative: 0.02, p_liq: 0.02 };

/** The slice of the web app's LoanView (GET /api/position) the alert job reads. */
export interface LoanSnapshot {
  id: string;
  protocol: "kamino" | "jupiter";
  marketName: string;
  owner: string;
  collateral: { symbol: string; isStock: boolean; shadow: number | null; oracle: number | null; grade: string | null }[];
  debt: { symbol: string; amount: number; valueUsd: number }[];
  debtUsd: number;
  health: { now: number | null; shadow: number | null; conservative: number | null };
  lowConfidence: boolean;
  probability: { t1: { p: number }; t2: { p: number } } | null;
  fixes: {
    kind: "repay-from-wallet" | "repay-with-collateral" | "add-collateral";
    feasible: boolean;
    amountUsd: number | null;
    amountToken: number | null;
    asset: string;
    costUsd: number | null;
    healthAfter: number | null;
  }[];
  bindingCheckpoint: "T1" | "T2";
}

export interface PositionSnapshot {
  mode: "live" | "demo";
  wallet: string;
  loans: LoanSnapshot[];
  notice: string | null;
  readAt: string;
}

export interface Rule {
  id: string;
  wallet: string;
  loan: string | null;
  metric: Metric;
  threshold: number;
  target: number;
  state: "armed" | "fired";
  lastFiredAt: Date | null;
}

export function metricValue(m: Metric, l: LoanSnapshot): number | null {
  if (m === "health_shadow") return l.health.shadow;
  if (m === "health_conservative") return l.health.conservative;
  if (!l.probability) return null;
  return Math.max(l.probability.t1.p, l.probability.t2.p);
}

export function breached(m: Metric, value: number, threshold: number): boolean {
  return METRICS[m].dir === "below" ? value < threshold : value > threshold;
}

function safeAgain(m: Metric, value: number, threshold: number): boolean {
  const g = REARM_MARGIN[m];
  return METRICS[m].dir === "below" ? value >= threshold + g : value <= threshold - g;
}

/** The loan a rule watches (its own loan, or the worst of the wallet's loans) and its value. */
export function pickLoan(rule: Pick<Rule, "loan" | "metric">, loans: LoanSnapshot[]): { loan: LoanSnapshot; value: number } | null {
  const pool = rule.loan ? loans.filter((l) => l.id === rule.loan) : loans;
  let best: { loan: LoanSnapshot; value: number } | null = null;
  for (const l of pool) {
    // Grade C shadow never drives advice: such a loan is skipped, like the Position screen does.
    if (l.lowConfidence && rule.metric !== "p_liq") continue;
    const v = metricValue(rule.metric, l);
    if (v === null || !Number.isFinite(v)) continue;
    const worse = !best || (METRICS[rule.metric].dir === "below" ? v < best.value : v > best.value);
    if (worse) best = { loan: l, value: v };
  }
  return best;
}

export type Decision =
  | { action: "fire" | "remind"; loan: LoanSnapshot; value: number }
  | { action: "clear"; loan: LoanSnapshot; value: number }
  | { action: "none"; loan: LoanSnapshot | null; value: number | null; reason?: string };

/**
 * Fire once when the value crosses the threshold, remind every `remindHours` while it stays there,
 * and re-arm (with a "back to safe" note) once it is clearly back on the safe side.
 */
export function decide(rule: Rule, loans: LoanSnapshot[], now: Date, remindHours: number): Decision {
  const p = pickLoan(rule, loans);
  if (!p)
    return {
      action: "none",
      loan: null,
      value: null,
      reason: rule.loan && !loans.some((l) => l.id === rule.loan) ? "loan not found (repaid?)" : "no usable number (grade C or missing shadow)",
    };
  const hit = breached(rule.metric, p.value, rule.threshold);
  if (rule.state === "armed") return hit ? { action: "fire", ...p } : { action: "none", ...p };
  if (hit) {
    const last = rule.lastFiredAt?.getTime() ?? 0;
    return now.getTime() - last >= remindHours * 3600_000 ? { action: "remind", ...p } : { action: "none", ...p };
  }
  return safeAgain(rule.metric, p.value, rule.threshold) ? { action: "clear", ...p } : { action: "none", ...p };
}

// -- messages -----------------------------------------------------------------------------------

export interface Links {
  /** Solana Action API URL (GET metadata, POST builds the transaction). */
  action: string;
  /** dial.to page that renders the Action as a Blink for signing. */
  blink: string;
  /** The Fix screen; Blink-aware clients unfurl it through /actions.json. */
  fix: string;
  /** In-app inbox for this wallet. */
  inbox: string;
}

export function linksFor(webUrl: string, wallet: string, loan: string | null, target: number): Links {
  const q = new URLSearchParams({ wallet });
  if (loan) q.set("loan", loan);
  q.set("target", target.toFixed(2));
  const action = `${webUrl}/api/actions/fix?${q}`;
  return {
    action,
    blink: `https://dial.to/?action=${encodeURIComponent(`solana-action:${action}`)}&cluster=mainnet`,
    fix: `${webUrl}/app/fix?${q}`,
    inbox: `${webUrl}/app/alerts?wallet=${wallet}`,
  };
}

const f2 = (n: number | null | undefined) => (n === null || n === undefined || !Number.isFinite(n) ? "–" : n.toFixed(2));
const pct = (n: number) => `${(n * 100).toFixed(n < 0.01 ? 2 : 1)}%`;
const usd = (n: number) => `$${n.toLocaleString("en-US", { maximumFractionDigits: n < 100 ? 2 : 0 })}`;
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

export function fmtValue(m: Metric, v: number | null): string {
  if (v === null) return "–";
  return m === "p_liq" ? pct(v) : v.toFixed(2);
}

export function ruleText(m: Metric, threshold: number): string {
  return `${METRICS[m].short} ${METRICS[m].dir === "below" ? "under" : "over"} ${fmtValue(m, threshold)}`;
}

export function loanName(l: LoanSnapshot): string {
  const stocks = l.collateral.filter((c) => c.isStock).map((c) => c.symbol);
  return `${stocks.join(" + ") || "Stock"} loan on ${l.marketName}`;
}

/** Plain-text alert body, the same for Telegram, webhooks and the inbox. */
export function composeMessage(
  kind: "fired" | "reminder" | "cleared" | "test",
  rule: Pick<Rule, "metric" | "threshold" | "target" | "wallet">,
  loan: LoanSnapshot,
  value: number,
  links: Links,
): { title: string; body: string } {
  const head =
    kind === "cleared"
      ? "Back on the safe side"
      : kind === "test"
        ? "Test alert"
        : kind === "reminder"
          ? "Still past your alert line"
          : "Alert";
  const title = `${head}: ${loanName(loan)}`;
  const lines: string[] = [];
  lines.push(`${METRICS[rule.metric].label}: ${fmtValue(rule.metric, value)} (rule: ${ruleText(rule.metric, rule.threshold)}).`);
  lines.push(
    `Health now at the frozen oracle ${f2(loan.health.now)} · at the shadow price ${f2(loan.health.shadow)} · at the band low ${f2(loan.health.conservative)}.`,
  );
  if (loan.probability)
    lines.push(`Odds of liquidation: ${pct(loan.probability.t1.p)} by T1 (Sun 20:00 ET), ${pct(loan.probability.t2.p)} by T2 (Mon 09:30 ET). Binding: ${loan.bindingCheckpoint}.`);
  lines.push(`Debt ${usd(loan.debtUsd)} · wallet ${short(rule.wallet)}.`);
  if (kind !== "cleared") {
    const fix = loan.fixes.find((x) => x.feasible && x.kind === "repay-from-wallet" && (x.amountUsd ?? 0) > 0)
      ?? loan.fixes.find((x) => x.feasible && (x.amountUsd ?? 0) > 0);
    if (fix && fix.amountToken !== null)
      lines.push(
        `Fix: ${fix.kind === "repay-from-wallet" ? "repay" : fix.kind === "add-collateral" ? "add" : "sell and repay with"} ${fix.amountToken.toLocaleString("en-US", { maximumFractionDigits: 4 })} ${fix.asset} (${usd(fix.amountUsd ?? 0)}) to reach health ${f2(fix.healthAfter)}.`,
      );
    lines.push(`Sign the fix in one step (Solana Action): ${links.blink}`);
    lines.push(`Open it in Unfreeze: ${links.fix}`);
  }
  lines.push("Shadow price data by CoinGecko API. Unfreeze measures risk; it is not financial advice.");
  return { title, body: lines.join("\n") };
}
