import type { Protocol } from "./codec";
import devnet from "./deployments/devnet.json" with { type: "json" };

export interface ReplicaReserve {
  slot: number;
  /** Replica ticker, e.g. TSLAx. */
  symbol: string;
  /** Underlying stock, e.g. TSLA (the Desk's asset key). */
  asset: string;
  name: string;
  /** Devnet replica mint (Token-2022, Scaled UI). */
  mint: string;
  feed: string;
  vault: string;
  decimals: number;
  /** Scaled UI multiplier copied from the mainnet mint. */
  multiplier: string;
  ltvBps: number;
  liqThresholdBps: number;
  liqBonusBps: number;
  /** The mainnet mint and reserve (Kamino reserve or Jupiter vault) this mirrors. */
  mainnetMint: string;
  mainnetReserve: string;
}

export interface ReplicaMarket {
  key: string;
  id: number;
  address: string;
  protocol: Protocol;
  name: string;
  liquidityVault: string;
  closeFactorBps: number;
  borrowRateBps: number;
  /** The mainnet market whose oracle and risk parameters this replica copies. */
  mirrors: { market: string; marketName: string };
  reserves: ReplicaReserve[];
}

export interface ReplicaPosition {
  label: string;
  owner: string;
  obligation: string;
  market: string;
  /** The real mainnet loan this one copies (scaled), as recorded by the recorder. */
  mirrors: {
    protocol: Protocol;
    market: string;
    account: string;
    healthAtSeed: string;
    debtUsd: string;
    scale: string;
  };
}

export interface ReplicaDeployment {
  cluster: "devnet";
  programId: string;
  admin: string;
  /** Posts oracle prices, liquidates, and is mint authority of every replica mint (faucet). */
  keeper: string;
  usdcMint: string;
  usdcDecimals: number;
  markets: ReplicaMarket[];
  positions: ReplicaPosition[];
  updatedAt: string;
}

export const REPLICA_DEPLOYMENT = devnet as ReplicaDeployment;

export function replicaMarket(
  key: string,
  d: ReplicaDeployment = REPLICA_DEPLOYMENT,
): ReplicaMarket | undefined {
  return d.markets.find((m) => m.key === key || m.address === key);
}

/** Every replica mint once (markets share them). */
export function replicaMints(d: ReplicaDeployment = REPLICA_DEPLOYMENT): ReplicaReserve[] {
  const seen = new Map<string, ReplicaReserve>();
  for (const m of d.markets) for (const r of m.reserves) if (!seen.has(r.mint)) seen.set(r.mint, r);
  return [...seen.values()];
}
