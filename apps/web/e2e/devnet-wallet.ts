// Test-only: registers a Wallet Standard wallet in the page, the way Phantom or Solflare do, so the
// devnet specs can connect and sign like a user. Its key never enters the page: the page asks Node
// to sign through an exposed function. The app ships no wallet of its own.
import { readFileSync } from "node:fs";
import {
  ComputeBudgetProgram,
  Keypair,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import type { Page } from "@playwright/test";

export const E2E_WALLET_NAME = "E2E Devnet Wallet";

/** Keypair file (JSON byte array) of a devnet wallet that holds a little SOL: E2E_DEVNET_WALLET. */
export function e2eKeypair(): Keypair | null {
  const p = process.env.E2E_DEVNET_WALLET;
  if (!p) return null;
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p, "utf8")) as number[]));
}

/**
 * What Phantom, Solflare and Backpack do before signing a transaction the wallet alone signs: add
 * ComputeBudget instructions (unit limit, priority fee) when it has none. The relay must accept it.
 */
export function addPriorityFee(tx: VersionedTransaction): VersionedTransaction {
  if (tx.message.header.numRequiredSignatures !== 1) return tx;
  const msg = TransactionMessage.decompile(tx.message);
  if (msg.instructions.some((i) => i.programId.equals(ComputeBudgetProgram.programId))) return tx;
  msg.instructions.unshift(
    ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1_000 }),
  );
  return new VersionedTransaction(
    tx.version === "legacy" ? msg.compileToLegacyMessage() : msg.compileToV0Message(),
  );
}

export async function installDevnetWallet(page: Page, kp: Keypair): Promise<string> {
  await page.exposeFunction("__ufE2eSign", (b64: string) => {
    const tx = addPriorityFee(VersionedTransaction.deserialize(Buffer.from(b64, "base64")));
    tx.sign([kp]);
    return Buffer.from(tx.serialize()).toString("base64");
  });
  await page.addInitScript(
    ({ name, address, publicKey }) => {
      const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
      const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
      const listeners: Record<string, ((p: unknown) => void)[]> = {};
      const account = {
        address,
        publicKey: Uint8Array.from(publicKey),
        chains: ["solana:devnet"],
        features: ["solana:signTransaction"],
      };
      const sign = (window as unknown as { __ufE2eSign: (s: string) => Promise<string> })
        .__ufE2eSign;
      const wallet = {
        version: "1.0.0",
        name,
        icon: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxIDEiLz4=",
        chains: ["solana:devnet"],
        accounts: [] as (typeof account)[],
        features: {
          "standard:connect": {
            version: "1.0.0",
            connect: async () => {
              wallet.accounts = [account];
              for (const l of listeners.change ?? []) l({ accounts: wallet.accounts });
              return { accounts: wallet.accounts };
            },
          },
          "standard:disconnect": {
            version: "1.0.0",
            disconnect: async () => {
              wallet.accounts = [];
              for (const l of listeners.change ?? []) l({ accounts: [] });
            },
          },
          "standard:events": {
            version: "1.0.0",
            on: (event: string, l: (p: unknown) => void) => {
              (listeners[event] ??= []).push(l);
              return () => {
                listeners[event] = (listeners[event] ?? []).filter((x) => x !== l);
              };
            },
          },
          "solana:signTransaction": {
            version: "1.0.0",
            supportedTransactionVersions: ["legacy", 0],
            signTransaction: async (...inputs: { transaction: Uint8Array }[]) =>
              Promise.all(
                inputs.map(async (i) => ({
                  signedTransaction: unb64(await sign(b64(i.transaction))),
                })),
              ),
          },
        },
      };
      const register = ({ register }: { register: (w: unknown) => void }) => register(wallet);
      window.addEventListener("wallet-standard:app-ready", (e) =>
        register((e as CustomEvent).detail as { register: (w: unknown) => void }),
      );
      window.dispatchEvent(
        new CustomEvent("wallet-standard:register-wallet", { detail: register }),
      );
    },
    {
      name: E2E_WALLET_NAME,
      address: kp.publicKey.toBase58(),
      publicKey: Array.from(kp.publicKey.toBytes()),
    },
  );
  return kp.publicKey.toBase58();
}

/** Open the page's Connect wallet menu inside `scope` and pick the test wallet. */
export async function connectDevnetWallet(scope: import("@playwright/test").Locator) {
  await scope.getByRole("button", { name: "Connect wallet" }).click();
  await scope.getByRole("menuitem", { name: E2E_WALLET_NAME }).click();
}
