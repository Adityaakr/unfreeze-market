// Server-only: the quote signer, demo-USDC faucet and keyed senders for the
// admin and settler. Never import this from browser code; it reads secrets
// from the environment.
import {
  addSignersToTransactionMessage,
  appendTransactionMessageInstructions,
  createKeyPairFromBytes,
  createKeyPairFromPrivateKeyBytes,
  createKeyPairSignerFromBytes,
  createKeyPairSignerFromPrivateKeyBytes,
  createSolanaRpc,
  createSolanaRpcSubscriptions,
  createTransactionMessage,
  getAddressFromPublicKey,
  getBase58Encoder,
  getSignatureFromTransaction,
  lamports,
  pipe,
  sendAndConfirmTransactionFactory,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signBytes,
  signTransactionMessageWithSigners,
  type Address,
  type Instruction,
  type KeyPairSigner,
  type Signature,
} from "@solana/kit";
import { getTransferSolInstruction } from "@solana-program/system";
import {
  findAssociatedTokenPda,
  getCreateAssociatedTokenIdempotentInstruction,
  getMintToInstruction,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token";

import type { Pool, Series } from "./codec";
import { BPS, DEVNET_RPC_URL } from "./constants";
import { maxPayout } from "./payout";
import { quoteMessage, type QuoteTerms, type SignedQuote } from "./quote";
import { capacity, type WithAddress } from "./read";

// -- secrets ---------------------------------------------------------------------

/** A 64-byte secret key (or 32-byte seed) as base58 or a JSON byte array (solana-keygen format). */
export function parseSecret(secret: string): Uint8Array {
  const s = secret.trim();
  const bytes = s.startsWith("[") ? Uint8Array.from(JSON.parse(s) as number[]) : Uint8Array.from(getBase58Encoder().encode(s));
  if (bytes.length !== 64 && bytes.length !== 32) throw new Error("secret must be 32 or 64 bytes");
  return bytes;
}

export async function signerFromSecret(secret: string): Promise<KeyPairSigner> {
  const b = parseSecret(secret);
  return b.length === 64 ? createKeyPairSignerFromBytes(b) : createKeyPairSignerFromPrivateKeyBytes(b);
}

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

// -- quote signer ------------------------------------------------------------------

export interface QuoteSigner {
  address: Address;
  sign(message: Uint8Array): Promise<Uint8Array>;
}

export async function createQuoteSigner(secret: string): Promise<QuoteSigner> {
  const b = parseSecret(secret);
  const kp = b.length === 64 ? await createKeyPairFromBytes(b) : await createKeyPairFromPrivateKeyBytes(b);
  const address = await getAddressFromPublicKey(kp.publicKey);
  return { address, sign: async (m) => Uint8Array.from(await signBytes(kp.privateKey, m)) };
}

let envSigner: Promise<QuoteSigner> | undefined;
/** The signer from QUOTE_SIGNER_SECRET, created once. */
export function quoteSignerFromEnv(): Promise<QuoteSigner> {
  envSigner ??= createQuoteSigner(requireEnv("QUOTE_SIGNER_SECRET"));
  return envSigner;
}

export async function signQuote(signer: QuoteSigner, terms: QuoteTerms): Promise<SignedQuote> {
  return { terms, signer: signer.address, signature: await signer.sign(quoteMessage(terms)) };
}

// -- pricing adapter -----------------------------------------------------------------

export interface CoverPricingInput {
  stock: string;
  /** USDC base units. */
  notional: bigint;
  strikeBps: number;
  widthBps: number;
  series: WithAddress<Series>;
  pool: WithAddress<Pool>;
  nowUnix: number;
}

export interface CoverPricing {
  /** USDC base units. */
  premium: bigint;
  probAnyPayout?: number;
  /** USDC base units. */
  expectedPayout?: bigint;
  /** Short label of the pricing method, shown with the quote. */
  method: string;
}

/** The engine's cover pricing (@unfreeze/engine), injected by the caller. */
export type CoverPricer = (input: CoverPricingInput) => Promise<CoverPricing> | CoverPricing;

export class QuoteRefused extends Error {}

/**
 * Price, check and sign one purchase. Refuses terms the program would refuse,
 * so the buyer never signs a transaction that is bound to fail.
 */
export async function issueQuote(input: {
  signer: QuoteSigner;
  pricer: CoverPricer;
  pool: WithAddress<Pool>;
  series: WithAddress<Series>;
  buyer: Address;
  notional: bigint;
  strikeBps: number;
  widthBps: number;
  ttlSecs?: number;
  nowUnix?: number;
}): Promise<{ quote: SignedQuote; pricing: CoverPricing }> {
  const now = input.nowUnix ?? Math.floor(Date.now() / 1000);
  const { series, pool } = input;
  if (input.notional <= 0n) throw new QuoteRefused("notional must be positive");
  if (!(input.widthBps > 0 && input.strikeBps >= 0 && input.strikeBps + input.widthBps <= BPS)) {
    throw new QuoteRefused("strike and width must satisfy 0 < width, strike + width <= 100%");
  }
  if (series.status === "settled" || now >= Number(series.settleTs)) throw new QuoteRefused("this series no longer sells cover");
  const room = capacity(pool, series.stock);
  if (maxPayout(input.notional, input.widthBps) > room.maxNewPayout) {
    throw new QuoteRefused(`pool can back at most ${room.maxNewPayout} USDC base units of max payout on ${series.stock}`);
  }
  const pricing = await input.pricer({
    stock: series.stock,
    notional: input.notional,
    strikeBps: input.strikeBps,
    widthBps: input.widthBps,
    series,
    pool,
    nowUnix: now,
  });
  if (pricing.premium < 0n) throw new QuoteRefused("pricer returned a negative premium");
  const terms: QuoteTerms = {
    pool: pool.address,
    series: series.address,
    buyer: input.buyer,
    stock: series.stock,
    notional: input.notional,
    strikeBps: input.strikeBps,
    widthBps: input.widthBps,
    premium: pricing.premium,
    expiry: BigInt(now + (input.ttlSecs ?? 60)),
    nonce: randomNonce(),
  };
  return { quote: await signQuote(input.signer, terms), pricing };
}

function randomNonce(): bigint {
  const b = new BigUint64Array(1);
  crypto.getRandomValues(b);
  return b[0] ?? 0n;
}

// -- sending with server keys -----------------------------------------------------------

export function devnetClients(url = process.env.COVER_RPC_URL ?? DEVNET_RPC_URL) {
  const rpc = createSolanaRpc(url);
  const rpcSubscriptions = createSolanaRpcSubscriptions(url.replace(/^http/, "ws"));
  return { rpc, rpcSubscriptions, send: sendAndConfirmTransactionFactory({ rpc, rpcSubscriptions }) };
}

export type Clients = ReturnType<typeof devnetClients>;

/** Sign with `payer` (fee payer) plus any extra signers, send, confirm. */
export async function sendInstructions(
  c: Clients,
  payer: KeyPairSigner,
  instructions: Instruction[],
  extraSigners: KeyPairSigner[] = [],
): Promise<Signature> {
  const { value: blockhash } = await c.rpc.getLatestBlockhash({ commitment: "confirmed" }).send();
  const msg = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
    (m) => appendTransactionMessageInstructions(instructions, m),
    (m) => addSignersToTransactionMessage([payer, ...extraSigners], m),
  );
  const tx = await signTransactionMessageWithSigners(msg);
  await c.send(tx as Parameters<Clients["send"]>[0], { commitment: "confirmed" });
  return getSignatureFromTransaction(tx);
}

// -- demo faucet ---------------------------------------------------------------------------

/**
 * Mint demo USDC (and optionally a little devnet SOL for fees) to a wallet, so a
 * judge can buy cover on devnet. `faucet` is the demo mint's authority.
 */
export async function fundDemoWallet(
  c: Clients,
  input: { faucet: KeyPairSigner; usdcMint: Address; wallet: Address; usdc: bigint; solLamports?: bigint },
): Promise<{ signature: Signature; ata: Address }> {
  const [ata] = await findAssociatedTokenPda({ owner: input.wallet, mint: input.usdcMint, tokenProgram: TOKEN_PROGRAM_ADDRESS });
  const ixs: Instruction[] = [
    getCreateAssociatedTokenIdempotentInstruction({ payer: input.faucet, ata, owner: input.wallet, mint: input.usdcMint }),
    getMintToInstruction({ mint: input.usdcMint, token: ata, mintAuthority: input.faucet, amount: input.usdc }),
  ];
  if (input.solLamports && input.solLamports > 0n) {
    ixs.push(getTransferSolInstruction({ source: input.faucet, destination: input.wallet, amount: lamports(input.solLamports) }));
  }
  return { signature: await sendInstructions(c, input.faucet, ixs), ata };
}

/** The faucet signer from COVER_FAUCET_SECRET. */
export const faucetSignerFromEnv = () => signerFromSecret(requireEnv("COVER_FAUCET_SECRET"));
/** The settler signer from COVER_SETTLER_SECRET. */
export const settlerSignerFromEnv = () => signerFromSecret(requireEnv("COVER_SETTLER_SECRET"));
