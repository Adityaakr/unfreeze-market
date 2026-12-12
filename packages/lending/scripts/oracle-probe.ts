// Reads each stock market's oracle price and last update once and prints JSON.
// Run twice ten minutes apart during the weekend to see which oracles freeze.
// Usage: pnpm --filter @unfreeze/lending exec tsx scripts/oracle-probe.ts
import { readOracleSnapshot } from "../src/oracle.js";

const snap = await readOracleSnapshot();
console.log(JSON.stringify(snap, null, 2));
