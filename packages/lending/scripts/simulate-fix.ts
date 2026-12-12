// Builds and simulates every fix for one loan (mainnet simulateTransaction only; never signs or sends).
// Usage:
//   tsx scripts/simulate-fix.ts kamino <market> <obligation> <repayAmount> [shadowPricePerShare]
//   tsx scripts/simulate-fix.ts jupiter <vaultId> <nftId> <repayAmount> [shadowPricePerShare]
import Decimal from "decimal.js";
import { buildFixOptions, getJupiterVaultLoan, getKaminoLoan, type Loan } from "../src/index.js";

const [protocol, a, b, repay = "1", shadow] = process.argv.slice(2);
if (!protocol || !a || !b)
  throw new Error(
    "usage: simulate-fix.ts kamino|jupiter <market|vaultId> <obligation|nftId> [repay] [shadow]",
  );

const loan: Loan | null =
  protocol === "kamino"
    ? await getKaminoLoan(a, b)
    : await getJupiterVaultLoan(Number(a), Number(b));
if (!loan) throw new Error("loan not found");
console.log(
  `loan ${loan.id} owner ${loan.owner} ltv ${new Decimal(loan.ltv).toFixed(4)} health ${loan.health}`,
);

const stock = loan.collateral.find((c) => c.isStock) ?? loan.collateral[0]!;
const results = await buildFixOptions(loan, {
  repayAmount: repay,
  addCollateralAmount: new Decimal(stock.amount).div(100).toString(),
  ...(shadow ? { shadowPricePerShare: shadow } : {}),
});
for (const r of results) {
  if ("error" in r) {
    console.log(`\n[${r.kind}] REFUSED: ${r.error}`);
    continue;
  }
  console.log(`\n[${r.kind}] ${r.summary ?? ""}`);
  console.log(
    `  tx ${r.sizeBytes} bytes, simulation ${r.simulation.ok ? "OK" : "FAILED"}: ${r.simulation.message}`,
  );
  if (r.simulation.unitsConsumed) console.log(`  compute units ${r.simulation.unitsConsumed}`);
  for (const g of r.guards) console.log(`  guard ${g.name}: ${g.ok ? "ok" : "FAIL"} (${g.detail})`);
  if (!r.simulation.ok)
    console.log(
      r.simulation.logs
        .slice(-8)
        .map((l) => "    " + l)
        .join("\n"),
    );
}
