"use client";

import type { VersionedTransaction } from "@solana/web3.js";

const b64ToBytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const bytesToB64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));

export async function postJson<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok || j.error) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j;
}

/** Have the wallet sign an unsigned devnet transaction, then relay it through /api/devnet/submit. */
export async function signAndSend(
  txBase64: string,
  signTransaction: <T extends VersionedTransaction>(tx: T) => Promise<T>,
): Promise<{ signature: string; explorer: string }> {
  const { VersionedTransaction } = await import("@solana/web3.js");
  const tx = VersionedTransaction.deserialize(b64ToBytes(txBase64));
  const signed = await signTransaction(tx);
  return postJson("/api/devnet/submit", { tx: bytesToB64(signed.serialize()) });
}
