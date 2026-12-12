// Compile unsigned v0 transactions for the user's wallet and simulate them (never signs, never sends).
import {
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  compressTransactionMessageUsingAddressLookupTables,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  type Blockhash,
  type Instruction,
} from "@solana/kit";
import {
  PublicKey,
  TransactionMessage,
  VersionedTransaction,
  type AddressLookupTableAccount,
  type TransactionInstruction,
} from "@solana/web3.js";
import { fetchJson, rpcUrl } from "../rpc.js";
import { explainFailure } from "./errors.js";

export const MAX_TX_BYTES = 1232;

export interface Simulation {
  ok: boolean;
  /** Plain-English result for the user. */
  message: string;
  err: unknown;
  logs: string[];
  unitsConsumed: number | null;
}

export interface UnsignedTx {
  /** Base64 wire transaction (v0, zeroed signatures) for the wallet to sign. */
  txBase64: string;
  sizeBytes: number;
  blockhash: string;
  lastValidBlockHeight: number;
}

interface LatestBlockhash {
  blockhash: string;
  lastValidBlockHeight: number;
}

async function rpcCall<T>(method: string, params: unknown[], url = rpcUrl()): Promise<T> {
  const res = await fetchJson<{ result?: T; error?: { message: string } }>(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (res.error) throw new Error(`${method}: ${res.error.message}`);
  return res.result as T;
}

export async function latestBlockhash(): Promise<LatestBlockhash> {
  const r = await rpcCall<{ value: LatestBlockhash }>("getLatestBlockhash", [
    { commitment: "confirmed" },
  ]);
  return r.value;
}

/** Compiles @solana/kit instructions into an unsigned v0 transaction. */
export async function compileKitTx(
  feePayer: string,
  ixs: Instruction[],
  lookupTables: Record<string, string[]> = {},
): Promise<UnsignedTx> {
  const bh = await latestBlockhash();
  const luts = Object.fromEntries(
    Object.entries(lookupTables).map(([k, v]) => [address(k), v.map((a) => address(a))]),
  );
  const msg = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(address(feePayer), m),
    (m) =>
      setTransactionMessageLifetimeUsingBlockhash(
        {
          blockhash: bh.blockhash as Blockhash,
          lastValidBlockHeight: BigInt(bh.lastValidBlockHeight),
        },
        m,
      ),
    (m) => appendTransactionMessageInstructions(ixs, m),
    (m) => compressTransactionMessageUsingAddressLookupTables(m, luts),
  );
  const tx = compileTransaction(msg);
  const txBase64 = getBase64EncodedWireTransaction(tx);
  return { txBase64, sizeBytes: Buffer.from(txBase64, "base64").length, ...bh };
}

/** Compiles web3.js instructions into an unsigned v0 transaction. */
export async function compileLegacyIxsTx(
  feePayer: string,
  ixs: TransactionInstruction[],
  lookupTables: AddressLookupTableAccount[] = [],
): Promise<UnsignedTx> {
  const bh = await latestBlockhash();
  const message = new TransactionMessage({
    payerKey: new PublicKey(feePayer),
    recentBlockhash: bh.blockhash,
    instructions: ixs,
  }).compileToV0Message(lookupTables);
  const tx = new VersionedTransaction(message);
  let bytes: Uint8Array;
  try {
    bytes = tx.serialize();
  } catch {
    throw new Error(
      "The transaction is too large for one signature. Try a smaller amount or another fix.",
    );
  }
  return { txBase64: Buffer.from(bytes).toString("base64"), sizeBytes: bytes.length, ...bh };
}

/** simulateTransaction with signature checks off and a fresh blockhash. */
export async function simulateTx(txBase64: string): Promise<Simulation> {
  if (Buffer.from(txBase64, "base64").length > MAX_TX_BYTES) {
    return {
      ok: false,
      message:
        "The transaction is too large for one signature. Try a smaller amount or another fix.",
      err: "TransactionTooLarge",
      logs: [],
      unitsConsumed: null,
    };
  }
  const r = await rpcCall<{
    value: { err: unknown; logs: string[] | null; unitsConsumed?: number };
  }>("simulateTransaction", [
    txBase64,
    { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "confirmed" },
  ]);
  const logs = r.value.logs ?? [];
  const ok = r.value.err === null;
  return {
    ok,
    message: ok
      ? "Simulation passed: the transaction would succeed if signed now."
      : explainFailure(r.value.err, logs),
    err: r.value.err,
    logs,
    unitsConsumed: r.value.unitsConsumed ?? null,
  };
}
