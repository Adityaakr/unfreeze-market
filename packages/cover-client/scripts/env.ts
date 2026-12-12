// Shared setup for the devnet scripts. Keys come from the environment (or a
// gitignored .env): never from the repo.
//   COVER_ADMIN_KEYPAIR     path to the admin (deployer) keypair JSON
//   COVER_SETTLER_KEYPAIR   path, or COVER_SETTLER_SECRET
//   COVER_FAUCET_KEYPAIR    path, or COVER_FAUCET_SECRET (demo USDC mint authority)
//   QUOTE_SIGNER_SECRET     the quote key (base58 or JSON array), or QUOTE_SIGNER_KEYPAIR path
//   COVER_RPC_URL           defaults to https://api.devnet.solana.com
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import type { KeyPairSigner } from "@solana/kit";

import type { CoverDeployment } from "../src/deployment";
import {
  createQuoteSigner,
  devnetClients,
  signerFromSecret,
  type QuoteSigner,
} from "../src/server";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
for (const f of [process.env.COVER_ENV_FILE, `${ROOT}.env`, `${ROOT}apps/web/.env.local`]) {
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
  signerFromSecret(secret("COVER_ADMIN_SECRET", "COVER_ADMIN_KEYPAIR"));
export const settlerSigner = (): Promise<KeyPairSigner> =>
  signerFromSecret(secret("COVER_SETTLER_SECRET", "COVER_SETTLER_KEYPAIR"));
export const faucetSigner = (): Promise<KeyPairSigner> =>
  signerFromSecret(secret("COVER_FAUCET_SECRET", "COVER_FAUCET_KEYPAIR"));
export const quoteSigner = (): Promise<QuoteSigner> =>
  createQuoteSigner(secret("QUOTE_SIGNER_SECRET", "QUOTE_SIGNER_KEYPAIR"));

export const clients = () => devnetClients();

const DEPLOYMENT = fileURLToPath(new URL("../src/deployments/devnet.json", import.meta.url));

export function readDeployment(): CoverDeployment {
  const d = JSON.parse(readFileSync(DEPLOYMENT, "utf8")) as CoverDeployment;
  if (!d.pool) throw new Error("no devnet deployment yet: run pnpm devnet:bootstrap");
  return d;
}

export function writeDeployment(d: CoverDeployment): void {
  writeFileSync(DEPLOYMENT, JSON.stringify(d, null, 2) + "\n");
}

export const explorer = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;

/** "182.35" -> 182_350_000n (USD with 6 decimals). */
export function parseUsd6(s: string): bigint {
  const m = /^(\d+)(?:\.(\d{1,6}))?$/.exec(s.trim());
  if (!m) throw new Error(`bad price ${s}`);
  return BigInt(m[1]!) * 1_000_000n + BigInt((m[2] ?? "").padEnd(6, "0"));
}

export const fmtUsd6 = (v: bigint) =>
  `${v / 1_000_000n}.${(v % 1_000_000n).toString().padStart(6, "0")}`;
