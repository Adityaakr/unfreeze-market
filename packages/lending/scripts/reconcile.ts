// Reconciliation against each protocol's own figures (mainnet reads only).
//  1. Loan totals: sum of every loan's debt in a market vs the market's reported borrow total (within 1%).
//  2. Loan reads: our LTV, recomputed from the normalised legs, vs the protocol's own LTV
//     (Kamino REST API obligation stats; Jupiter Lend REST position amounts) within 0.1 pp.
// Also lists real wallets with stock-backed loans for testing.
// Usage: pnpm --filter @unfreeze/lending exec tsx scripts/reconcile.ts [--samples 8] [--only kamino|jupiter]
import Decimal from "decimal.js";
import {
  getJupiterStockVaults,
  getJupiterVaultLoans,
  getJupiterWalletLoans,
  getKaminoMarketLoans,
  getKaminoReserveMetrics,
  getKaminoWalletObligationsApi,
  KAMINO_STOCK_MARKETS,
  type Loan,
} from "../src/index.js";

const samples = Number(process.argv[process.argv.indexOf("--samples") + 1]) || 8;
const onlyArg = process.argv.indexOf("--only");
const only = onlyArg > 0 ? process.argv[onlyArg + 1] : undefined;
const PP = new Decimal("0.001");

/** LTV recomputed from the legs alone (amount x price x borrow factor over amount x price). */
function legLtv(l: Loan): Decimal {
  const dep = l.collateral.reduce(
    (s, c) => s.add(new Decimal(c.amount).mul(c.priceUsd)),
    new Decimal(0),
  );
  const debt = l.debt.reduce(
    (s, d) => s.add(new Decimal(d.amount).mul(d.priceUsd).mul(d.borrowFactor)),
    new Decimal(0),
  );
  return dep.gt(0) ? debt.div(dep) : new Decimal(0);
}

const report: Record<string, unknown> = { at: new Date().toISOString() };
const wallets: Array<{
  protocol: string;
  market: string;
  owner: string;
  id: string;
  debtUsd: string;
  health: string | null;
  collateral: string;
}> = [];
let failures = 0;

// ---- Kamino
for (const m of only === "jupiter" ? [] : KAMINO_STOCK_MARKETS) {
  const loans = await getKaminoMarketLoans(m.address);
  const metrics = await getKaminoReserveMetrics(m.address);
  const reported = metrics.reduce((s, r) => s.add(r.totalBorrowUsd), new Decimal(0));
  const sum = loans.reduce((s, l) => s.add(l.debtValueUsd), new Decimal(0));
  const diff = reported.gt(0) ? sum.div(reported).sub(1).abs() : new Decimal(0);
  const totalsOk = reported.lt(1) || diff.lte(0.01);
  if (!totalsOk) failures++;
  const stockLoans = loans.filter((l) => l.hasStockCollateral && l.debt.length > 0);
  // Sample the largest stock-backed loans and check against Kamino's API.
  const sampled = [...stockLoans]
    .sort((a, b) => Number(b.debtValueUsd) - Number(a.debtValueUsd))
    .slice(0, samples);
  const checks = [];
  for (const l of sampled) {
    const api = (await getKaminoWalletObligationsApi(m.address, l.owner)).find(
      (o) => o.obligationAddress === l.id,
    );
    const ours = legLtv(l);
    const theirs = api ? new Decimal(api.refreshedStats.loanToValue) : null;
    const ok = theirs !== null && ours.sub(theirs).abs().lte(PP);
    if (!ok) failures++;
    checks.push({
      id: l.id,
      owner: l.owner,
      oursLtv: ours.toFixed(6),
      apiLtv: theirs?.toFixed(6) ?? null,
      sdkLtv: new Decimal(l.protocolLtv ?? 0).toFixed(6),
      ok,
    });
    wallets.push({
      protocol: "kamino",
      market: m.name,
      owner: l.owner,
      id: l.id,
      debtUsd: new Decimal(l.debtValueUsd).toFixed(2),
      health: l.health ? new Decimal(l.health).toFixed(3) : null,
      collateral: l.collateral.map((c) => c.symbol).join("+"),
    });
  }
  report[`kamino:${m.name}`] = {
    loans: loans.length,
    loansWithDebt: loans.filter((l) => l.debt.length).length,
    stockBackedLoansWithDebt: stockLoans.length,
    loansDebtUsd: sum.toFixed(2),
    reportedBorrowUsd: reported.toFixed(2),
    totalsDiffPct: diff.mul(100).toFixed(3),
    totalsOk,
    ltvChecks: checks,
  };
  console.error(
    `kamino ${m.name}: ${loans.length} loans, debt ${sum.toFixed(0)} vs reported ${reported.toFixed(0)} (${diff.mul(100).toFixed(3)}%), ${checks.filter((c) => c.ok).length}/${checks.length} ltv ok`,
  );
}

// ---- Jupiter Lend
for (const v of only === "kamino" ? [] : await getJupiterStockVaults()) {
  const loans = await getJupiterVaultLoans(v.id, { vault: v, resolveOwners: Math.min(samples, 4) });
  const sum = loans.reduce((s, l) => s.add(l.debtValueUsd), new Decimal(0));
  const reported = new Decimal(v.totalBorrow).div(new Decimal(10).pow(v.borrowToken.decimals));
  const diff = reported.gt(0) ? sum.div(reported).sub(1).abs() : new Decimal(0);
  const totalsOk = reported.lt(1) || diff.lte(0.01);
  if (!totalsOk) failures++;
  const checks = [];
  for (const l of loans.filter((x) => x.owner)) {
    const api = (await getJupiterWalletLoans(l.owner)).find((x) => x.id === l.id);
    const ours = new Decimal(l.ltv);
    const theirs = api ? new Decimal(api.ltv) : null;
    const ok = theirs !== null && ours.sub(theirs).abs().lte(PP);
    if (!ok) failures++;
    checks.push({
      id: l.id,
      owner: l.owner,
      oursLtv: ours.toFixed(6),
      apiLtv: theirs?.toFixed(6) ?? null,
      ok,
    });
    wallets.push({
      protocol: "jupiter",
      market: `vault ${v.id} ${v.supplyToken.symbol}/${v.borrowToken.symbol}`,
      owner: l.owner,
      id: l.id,
      debtUsd: new Decimal(l.debtValueUsd).toFixed(2),
      health: l.health ? new Decimal(l.health).toFixed(3) : null,
      collateral: v.supplyToken.symbol,
    });
  }
  report[`jupiter:${v.id}`] = {
    vault: `${v.supplyToken.symbol}/${v.borrowToken.symbol}`,
    loans: loans.length,
    loansWithDebt: loans.filter((l) => l.debt.length).length,
    loansDebt: sum.toFixed(2),
    reportedBorrow: reported.toFixed(2),
    totalsDiffPct: diff.mul(100).toFixed(3),
    totalsOk,
    ltvChecks: checks,
  };
  console.error(
    `jupiter ${v.id} ${v.supplyToken.symbol}/${v.borrowToken.symbol}: ${loans.length} loans, debt ${sum.toFixed(0)} vs reported ${reported.toFixed(0)} (${diff.mul(100).toFixed(3)}%), ${checks.filter((c) => c.ok).length}/${checks.length} ltv ok`,
  );
}

report.wallets = wallets;
report.failures = failures;
console.log(JSON.stringify(report, null, 2));
process.exitCode = failures ? 1 : 0;
