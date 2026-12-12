import { Connection } from "@solana/web3.js";
import type { LoanRow } from "../types";
import { throttledFetch } from "../throttle";

/**
 * Every open loan in Jupiter Lend's stock vaults, read from chain with @unfreeze/lending
 * (lend-read position decoding). The lending package is loaded lazily so a problem there only
 * disables this reader. Uses a throttled connection: whole-vault reads burst past public RPC limits.
 */
export async function readJupiterLoans(rpcUrl: string, errors: string[]): Promise<LoanRow[]> {
  const lending = await import("@unfreeze/lending");
  const conn = new Connection(rpcUrl, { commitment: "confirmed", fetch: throttledFetch(300) as never, disableRetryOnRateLimit: false });
  const client = lending.createJupiterClient(conn);
  const vaults = await lending.getJupiterStockVaults();
  const out: LoanRow[] = [];
  for (const v of vaults) {
    try {
      const loans = await lending.getJupiterVaultLoans(v.id, { vault: v, client });
      for (const l of loans) {
        if (!(Number(l.debtValueUsd) > 0)) continue;
        const liq = Number(l.depositValueUsd) * Number(l.liquidationLtv);
        out.push({
          protocol: "jupiter",
          market: v.address,
          account: l.id,
          owner: l.owner || null,
          collateral: l.collateral,
          debt: l.debt,
          depositedValueUsd: l.depositValueUsd,
          debtValueUsd: l.debtValueUsd,
          bfAdjustedDebtUsd: l.debtValueAdjustedUsd,
          allowedBorrowUsd: null,
          liquidationBorrowUsd: Number.isFinite(liq) ? String(liq) : null,
          lastUpdateSlot: null,
          extra: { vault_id: v.id, vault: lending.vaultName(v), ltv: l.ltv, liquidation_ltv: l.liquidationLtv, health: l.health, price_basis: "vault oraclePrice" },
        });
      }
    } catch (e) {
      errors.push(`jupiter loans vault ${v.id}: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`);
    }
  }
  return out;
}
