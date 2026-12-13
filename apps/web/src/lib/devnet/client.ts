"use client";

import type { VersionedTransaction } from "@solana/web3.js";
import type { DevnetBuild } from "./types";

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

export type SignTx = <T extends VersionedTransaction>(tx: T) => Promise<T>;
export type ActionResult = { build: DevnetBuild; signature: string; explorer: string };

/**
 * One devnet action, end to end: the server builds the transaction for the connected wallet and
 * simulates it; if devnet would reject it the action stops there with the reason; otherwise the
 * wallet signs and the server relays it to devnet and waits for confirmation.
 * `relay` is /api/devnet/submit (replica lending, needs the build's ticket) or /api/cover/submit.
 */
export async function runAction(
  buildUrl: string,
  body: Record<string, unknown>,
  signTransaction: SignTx,
  relay = "/api/devnet/submit",
  onBuilt?: (b: DevnetBuild) => void,
): Promise<ActionResult> {
  const build = await postJson<DevnetBuild>(buildUrl, body);
  onBuilt?.(build);
  if (!build.txBase64) throw new Error(build.error ?? "Nothing to sign.");
  if (build.simulation && !build.simulation.ok)
    throw new Error(`The network would reject this: ${build.simulation.message}`);
  const { VersionedTransaction } = await import("@solana/web3.js");
  const signed = await signTransaction(
    VersionedTransaction.deserialize(b64ToBytes(build.txBase64)),
  );
  const sent = await postJson<{ signature: string; explorer: string }>(relay, {
    tx: bytesToB64(signed.serialize()),
    ticket: build.ticket,
  });
  return { build, ...sent };
}
