// Lists real wallets with stock-backed Kamino loans (riskiest and largest), for tests and demos.
// Usage: pnpm --filter @unfreeze/lending exec tsx scripts/find-wallets.ts [marketAddress]
import Decimal from "decimal.js";
import { getKaminoMarketLoans, KAMINO_STOCK_MARKETS } from "../src/index.js";

const only = process.argv[2];
for (const m of KAMINO_STOCK_MARKETS.filter((x) => !only || x.address === only)) {
  const loans = (
    await getKaminoMarketLoans(m.address, { stockOnly: true, withDebtOnly: true })
  ).filter((l) => l.hasStockCollateral);
  const byHealth = [...loans]
    .sort((a, b) => new Decimal(a.health ?? 99).cmp(b.health ?? 99))
    .slice(0, 5);
  const byDebt = [...loans]
    .sort((a, b) => new Decimal(b.debtValueUsd).cmp(a.debtValueUsd))
    .slice(0, 5);
  console.log(
    JSON.stringify({
      market: m.name,
      stockLoansWithDebt: loans.length,
      riskiest: byHealth.map(row),
      largest: byDebt.map(row),
    }),
  );
}

function row(l: Awaited<ReturnType<typeof getKaminoMarketLoans>>[number]) {
  return {
    owner: l.owner,
    obligation: l.id,
    collateral: l.collateral
      .map((c) => `${new Decimal(c.uiAmount).toFixed(4)} ${c.symbol}`)
      .join(" + "),
    debt: l.debt.map((d) => `${new Decimal(d.amount).toFixed(2)} ${d.symbol}`).join(" + "),
    ltv: new Decimal(l.ltv).toFixed(4),
    liqLtv: new Decimal(l.liquidationLtv).toFixed(4),
    health: l.health ? new Decimal(l.health).toFixed(3) : null,
  };
}
