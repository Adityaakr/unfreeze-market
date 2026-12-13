// Shared setup for the devnet scripts. Keys come from the environment (or a gitignored env
// file named by REPLICA_ENV_FILE), never from the repo.
//   REPLICA_ADMIN_KEYPAIR   path to the admin (program deployer) keypair JSON, or REPLICA_ADMIN_SECRET
//   REPLICA_KEEPER_KEYPAIR  path to the keeper keypair JSON, or REPLICA_KEEPER_SECRET
//   REPLICA_RPC_URL         defaults to https://api.devnet.solana.com
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import type { KeyPairSigner } from "@solana/kit";

import type { ReplicaDeployment } from "../src/deployment";
import { replicaClients, signerFromSecret } from "../src/server";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
for (const f of [process.env.REPLICA_ENV_FILE, `${ROOT}.env`, `${ROOT}apps/web/.env.local`]) {
  if (f && existsSync(f)) process.loadEnvFile(f);
}

function secret(secretVar: string, fileVar: string): string {
  const s = process.env[secretVar];
  if (s) return s;
  const f = process.env[fileVar];
  if (f) return readFileSync(f, "utf8");
  throw new Error(`set ${secretVar} or ${fileVar}`);
}

export const adminSigner = (): Promise<KeyPairSigner> =>
  signerFromSecret(secret("REPLICA_ADMIN_SECRET", "REPLICA_ADMIN_KEYPAIR"));
export const keeperSigner = (): Promise<KeyPairSigner> =>
  signerFromSecret(secret("REPLICA_KEEPER_SECRET", "REPLICA_KEEPER_KEYPAIR"));

export const clients = () => replicaClients();

const DEPLOYMENT = fileURLToPath(new URL("../src/deployments/devnet.json", import.meta.url));

export function readDeployment(): ReplicaDeployment {
  return JSON.parse(readFileSync(DEPLOYMENT, "utf8")) as ReplicaDeployment;
}

export function writeDeployment(d: ReplicaDeployment): void {
  d.updatedAt = new Date().toISOString();
  writeFileSync(DEPLOYMENT, JSON.stringify(d, null, 2) + "\n");
}

export const explorer = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;

export const RECORDER_URL =
  process.env.RECORDER_API_URL ?? "https://recorder-production-0e34e716.up.railway.app";

/** Latest recorded mainnet loans (the recorder's read-only API). */
export async function recordedLoans(): Promise<RecordedLoan[]> {
  const r = await fetch(`${RECORDER_URL}/api/loans`);
  if (!r.ok) throw new Error(`recorder /api/loans ${r.status}`);
  return ((await r.json()) as { rows: RecordedLoan[] }).rows;
}

export interface RecordedLoan {
  minute: string;
  protocol: "kamino" | "jupiter";
  market: string;
  account: string;
  owner: string | null;
  collateral: {
    mint: string;
    symbol: string;
    reserve?: string;
    market_value_usd?: string;
    valueUsd?: string;
    maxLtv?: string;
    liquidationThreshold?: string;
    multiplier?: string;
  }[];
  debt: { symbol: string; market_value_usd?: string; valueUsd?: string }[];
  deposited_value_usd: string | null;
  debt_value_usd: string | null;
  bf_adjusted_debt_usd: string | null;
  allowed_borrow_usd: string | null;
  liquidation_borrow_usd: string | null;
  extra: Record<string, unknown> | null;
}
