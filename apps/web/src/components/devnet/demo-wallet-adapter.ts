"use client";

import {
  BaseSignerWalletAdapter,
  isVersionedTransaction,
  WalletNotConnectedError,
  WalletReadyState,
  type TransactionOrVersionedTransaction,
  type WalletName,
} from "@solana/wallet-adapter-base";
import { Keypair, type PublicKey, type TransactionVersion } from "@solana/web3.js";

export const DEMO_WALLET_NAME =
  "Unfreeze demo wallet (devnet)" as WalletName<"Unfreeze demo wallet (devnet)">;
const STORAGE_KEY = "uf_devnet_demo_wallet";

// A small snowflake mark on the brand gradient: the demo wallet in the wallet list.
const ICON =
  "data:image/svg+xml;base64," +
  (typeof btoa === "function"
    ? btoa(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7350ff"/><stop offset="1" stop-color="#22d3ee"/></linearGradient></defs><rect width="64" height="64" rx="16" fill="url(#g)"/><g stroke="#fff" stroke-width="4" stroke-linecap="round"><path d="M32 14v36M16.4 23l31.2 18M16.4 41l31.2-18"/></g></svg>`,
      )
    : "");

/**
 * A devnet-only wallet that lives in this browser (localStorage). It exists so a judge can run the
 * whole flow (open a replica loan, fix it, buy cover) without installing anything. It holds devnet
 * tokens with no value and refuses nothing on its own: every transaction it signs was built by the
 * app and is shown before signing.
 */
export class DemoWalletAdapter extends BaseSignerWalletAdapter<"Unfreeze demo wallet (devnet)"> {
  name = DEMO_WALLET_NAME;
  url = "https://unfreeze-market.vercel.app/app/devnet";
  icon = ICON;
  readonly supportedTransactionVersions: ReadonlySet<TransactionVersion> = new Set([
    "legacy",
    0,
  ] as const);
  private _keypair: Keypair | null = null;
  private _connecting = false;

  get readyState(): WalletReadyState {
    return typeof window === "undefined" ? WalletReadyState.Unsupported : WalletReadyState.Loadable;
  }
  get publicKey(): PublicKey | null {
    return this._keypair?.publicKey ?? null;
  }
  get connecting(): boolean {
    return this._connecting;
  }

  async connect(): Promise<void> {
    if (this._keypair) return;
    this._connecting = true;
    try {
      // Yield first: the provider subscribes to "connect" in an effect that can run after the
      // caller's, so a synchronous emit would be missed.
      await new Promise((r) => setTimeout(r, 0));
      this._keypair = loadOrCreate();
      this.emit("connect", this._keypair.publicKey);
    } finally {
      this._connecting = false;
    }
  }

  async disconnect(): Promise<void> {
    this._keypair = null;
    this.emit("disconnect");
  }

  async signTransaction<
    T extends TransactionOrVersionedTransaction<this["supportedTransactionVersions"]>,
  >(tx: T): Promise<T> {
    const kp = this._keypair;
    if (!kp) throw new WalletNotConnectedError();
    if (isVersionedTransaction(tx)) tx.sign([kp]);
    else tx.partialSign(kp);
    return tx;
  }
}

function loadOrCreate(): Keypair {
  const saved = window.localStorage.getItem(STORAGE_KEY);
  if (saved) {
    try {
      return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(saved) as number[]));
    } catch {
      /* fall through: make a new one */
    }
  }
  const kp = Keypair.generate();
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(kp.secretKey)));
  return kp;
}

/** Forget the demo wallet (a new one is made on next connect). */
export function resetDemoWallet(): void {
  window.localStorage.removeItem(STORAGE_KEY);
}
