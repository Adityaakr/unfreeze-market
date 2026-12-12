import type { Address } from "@solana/kit";

import devnet from "./deployments/devnet.json" with { type: "json" };

export interface CoverDeployment {
  cluster: "devnet";
  programId: Address;
  /** Demo USDC mint (6 decimals) created for the pool. */
  usdcMint: Address;
  pool: Address;
  vault: Address;
  admin: Address;
  settler: Address;
  quoteSigner: Address;
  /** Mint authority of the demo USDC, used by the faucet. */
  faucet: Address;
  /** Series opened by the bootstrap and series scripts, newest last. */
  series: { stock: string; address: Address; freezeTs: number; settleTs: number }[];
}

/** The live devnet deployment, or null before scripts/bootstrap.ts has run. */
export const DEVNET_DEPLOYMENT: CoverDeployment | null = devnet.pool
  ? (devnet as unknown as CoverDeployment)
  : null;
