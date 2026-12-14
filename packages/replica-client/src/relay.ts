// Relay tickets for the web app's devnet relay (/api/devnet/submit). The relay sends a
// wallet-signed transaction only if this server built it in the last 10 minutes. Wallets rewrite a
// transaction before they sign it: Phantom, Solflare and Backpack add ComputeBudget instructions
// (priority fee, unit limit), Phantom can add Lighthouse guard instructions, and some refresh the
// blockhash. So the ticket covers the transaction's intent, not its message bytes: the fee payer and
// every instruction (program, accounts with signer and writable flags, data) in order, leaving out
// only instructions of the programs in WALLET_ADDED_PROGRAMS. Any other change breaks the ticket.
// Server-only (node:crypto); exported from "./server".
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import {
  getBase64Encoder,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder,
} from "@solana/kit";

export const COMPUTE_BUDGET_PROGRAM = "ComputeBudget111111111111111111111111111111";
/** Lighthouse: assertion-only instructions Phantom appends to guard the result of a transaction. */
export const LIGHTHOUSE_PROGRAM = "L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95";
/** Programs whose instructions a wallet may add; they cannot move the signer's tokens. */
export const WALLET_ADDED_PROGRAMS: ReadonlySet<string> = new Set([
  COMPUTE_BUDGET_PROGRAM,
  LIGHTHOUSE_PROGRAM,
]);

export const TICKET_TTL_MS = 10 * 60_000;

export class RelayRejection extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export interface TransactionIntent {
  feePayer: string;
  /** Program of every instruction, wallet-added ones included, in order. */
  programs: string[];
  /** Whether any signature slot holds a signature. */
  signed: boolean;
  /** sha256 hex of the canonical intent (wallet-added instructions and the blockhash left out). */
  hash: string;
}

/** Decode wire bytes (legacy or v0) into the intent the relay ticket covers. */
export function transactionIntent(tx: string | Uint8Array): TransactionIntent {
  let decoded;
  try {
    const bytes = typeof tx === "string" ? getBase64Encoder().encode(tx) : tx;
    const t = getTransactionDecoder().decode(bytes);
    decoded = {
      signatures: Object.values(t.signatures),
      message: getCompiledTransactionMessageDecoder().decode(t.messageBytes),
    };
  } catch {
    throw new RelayRejection("That is not a Solana transaction.");
  }
  const m = decoded.message;
  if (m.version !== "legacy" && m.version !== 0)
    throw new RelayRejection("The relay sends legacy and v0 transactions only. Build it again.");
  if ("addressTableLookups" in m && (m.addressTableLookups?.length ?? 0) > 0)
    throw new RelayRejection(
      "Your wallet moved accounts into a lookup table, so the relay cannot check the transaction. Build it again.",
    );
  const keys = m.staticAccounts.map(String);
  const h = m.header;
  const signers = h.numSignerAccounts;
  const isSigner = (i: number) => i < signers;
  const isWritable = (i: number) =>
    i < signers
      ? i < signers - h.numReadonlySignerAccounts
      : i < keys.length - h.numReadonlyNonSignerAccounts;
  const key = (i: number) => {
    const k = keys[i];
    if (k === undefined) throw new RelayRejection("That is not a Solana transaction.");
    return k;
  };
  const feePayer = key(0);
  const programs: string[] = [];
  const kept: string[] = [];
  for (const ix of m.instructions) {
    const program = key(ix.programAddressIndex);
    programs.push(program);
    if (WALLET_ADDED_PROGRAMS.has(program)) continue;
    const accounts = (ix.accountIndices ?? [])
      .map((i) => `${key(i)}:${isSigner(i) ? "s" : "-"}${isWritable(i) ? "w" : "r"}`)
      .join(",");
    kept.push(`${program}|${accounts}|${Buffer.from(ix.data ?? new Uint8Array()).toString("hex")}`);
  }
  const hash = createHash("sha256")
    .update(`unfreeze-relay-intent-v1\n${feePayer}\n${kept.join("\n")}`)
    .digest("hex");
  const signed = decoded.signatures.some((s) => s && s.some((b) => b !== 0));
  return { feePayer, programs, signed, hash };
}

const mac = (key: Uint8Array, exp: number, hash: string) =>
  createHmac("sha256", key).update(`${exp}.${hash}`).digest();

/** A ticket for a transaction this server built: `<expiry ms>.<hmac hex>`. */
export function issueTicket(key: Uint8Array, tx: string | Uint8Array, now = Date.now()): string {
  const exp = now + TICKET_TTL_MS;
  return `${exp}.${mac(key, exp, transactionIntent(tx).hash).toString("hex")}`;
}

/**
 * Check a signed transaction against the ticket its build returned: throws RelayRejection unless
 * the intent is unchanged and the ticket has not expired. Returns the signed transaction's intent.
 */
export function checkTicket(
  key: Uint8Array,
  ticket: unknown,
  signed: string | Uint8Array,
  now = Date.now(),
): TransactionIntent {
  const [expS, got] = typeof ticket === "string" ? ticket.split(".") : [];
  const exp = Number(expS);
  if (!got || !/^[0-9a-f]{64}$/.test(got) || !Number.isFinite(exp))
    throw new RelayRejection("Build the transaction here first.");
  if (now > exp)
    throw new RelayRejection("That transaction is older than 10 minutes. Build it again.", 410);
  const intent = transactionIntent(signed);
  const want = mac(key, exp, intent.hash);
  if (!timingSafeEqual(Buffer.from(got, "hex"), want))
    throw new RelayRejection(
      "Your wallet changed the transaction beyond adding network-fee settings, so the relay will not send it. Build it again; if this repeats, turn off any transaction-modifying feature in the wallet.",
      403,
    );
  return intent;
}
