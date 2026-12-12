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
  createDefaultRpcTransport,
  createSolanaRpcFromTransport,
  createTransactionMessage,
  getAddressFromPublicKey,
  getBase58Encoder,
  getBase64EncodedWireTransaction,
  lamports,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signBytes,
  signTransactionMessageWithSigners,
  type Address,
  type Instruction,
  type KeyPairSigner,
  type Rpc,
  type RpcTransport,
  type Signature,
  type SolanaRpcApi,
  type Transaction,
} from "@solana/kit";
import { getTransferSolInstruction } from "@solana-program/system";
import {
  findAssociatedTokenPda,
  getCreateAssociatedTokenIdempotentInstruction,
  getMintToInstruction,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token";

import {
  priceCoverConditional,
  priceCoverUnconditional,
  type CoverPrice,
  type ErrorDistribution,
} from "@unfreeze/engine";

import type { Pool, Series } from "./codec";
import { BPS, DEVNET_RPC_URL } from "./constants";
import { maxPayout } from "./payout";
import { quoteMessage, type QuoteTerms, type SignedQuote } from "./quote";
import { capacity, type WithAddress } from "./read";

// -- secrets ---------------------------------------------------------------------

/** A 64-byte secret key (or 32-byte seed) as base58 or a JSON byte array (solana-keygen format). */
export function parseSecret(secret: string): Uint8Array {
  const s = secret.trim();
  const bytes = s.startsWith("[")
    ? Uint8Array.from(JSON.parse(s) as number[])
    : Uint8Array.from(getBase58Encoder().encode(s));
  if (bytes.length !== 64 && bytes.length !== 32) throw new Error("secret must be 32 or 64 bytes");
  return bytes;
}

export async function signerFromSecret(secret: string): Promise<KeyPairSigner> {
  const b = parseSecret(secret);
  return b.length === 64
    ? createKeyPairSignerFromBytes(b)
    : createKeyPairSignerFromPrivateKeyBytes(b);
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
  const kp =
    b.length === 64 ? await createKeyPairFromBytes(b) : await createKeyPairFromPrivateKeyBytes(b);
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

const usd = (base: bigint) => (Number(base) / 1e6).toFixed(6);
const termsFor = (i: CoverPricingInput) => ({
  notionalUsd: usd(i.notional),
  strike: i.strikeBps / BPS,
  width: i.widthBps / BPS,
});
const utilisation = (i: CoverPricingInput) => {
  const after = i.pool.locked + maxPayout(i.notional, i.widthBps);
  return i.pool.capital > 0n ? Number(after) / Number(i.pool.capital) : 1;
};
function toPricing(p: CoverPrice, method: string): CoverPricing {
  const base = (d: { mul(n: number): { toFixed(dp: number): string } }) =>
    BigInt(d.mul(1e6).toFixed(0));
  return {
    premium: base(p.premiumUsd),
    probAnyPayout: p.probabilityOfPayout,
    expectedPayout: base(p.fairUsd),
    method,
  };
}

/**
 * Before the freeze: the engine's unconditional price from the stock's history
 * of Friday-close to Monday-open log returns (research/out/gaps.json).
 */
export function historyPricer(logGaps: readonly number[], lambda0?: string): CoverPricer {
  const history = logGaps.map((r, i) => ({
    date: String(i),
    fridayClose: "1",
    mondayOpen: Math.exp(r).toString(),
  }));
  return (i) =>
    toPricing(
      priceCoverUnconditional(termsFor(i), history, { utilisation: utilisation(i), lambda0 }),
      `history n=${history.length}`,
    );
}

/**
 * During the weekend: the engine's conditional price from the live shadow price
 * and the simulator's error distribution. Prices are USD per share.
 */
export function conditionalPricer(input: {
  referenceClose: string;
  shadowPrice: string;
  sigma: number;
  dist: ErrorDistribution;
  lambda0?: string;
}): CoverPricer {
  return (i) =>
    toPricing(
      priceCoverConditional(termsFor(i), {
        referenceClose: input.referenceClose,
        shadowPrice: input.shadowPrice,
        sigma: input.sigma,
        dist: input.dist,
        hoursToSettlement: Math.max(0, (Number(i.series.settleTs) - i.nowUnix) / 3600),
        utilisation: utilisation(i),
        lambda0: input.lambda0,
      }),
      "conditional on shadow price",
    );
}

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
  if (pool.totalShares === 0n) throw new QuoteRefused("the pool has no underwriters");
  if ((series.status !== "open" && series.status !== "frozen") || now >= Number(series.settleTs))
    throw new QuoteRefused("this series no longer sells cover");
  const room = capacity(pool, series.stock);
  if (maxPayout(input.notional, input.widthBps) > room.maxNewPayout) {
    throw new QuoteRefused(
      `pool can back at most ${room.maxNewPayout} USDC base units of max payout on ${series.stock}`,
    );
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

/** Retries 429s and transient network errors with exponential backoff (public devnet RPC is strict). */
function withBackoff(transport: RpcTransport, maxRetries = 6): RpcTransport {
  return (async <T>(config: Parameters<RpcTransport>[0]) => {
    let delay = 500;
    for (let attempt = 0; ; attempt++) {
      try {
        return await transport<T>(config);
      } catch (err) {
        const msg = String((err as { message?: string })?.message ?? err);
        const status = (err as { context?: { statusCode?: number } })?.context?.statusCode;
        const retry =
          status === 429 ||
          (status !== undefined && status >= 500) ||
          /429|Too Many|ECONNRESET|ETIMEDOUT|fetch failed/i.test(msg);
        if (attempt >= maxRetries || !retry) throw err;
        await new Promise((r) => setTimeout(r, delay + Math.random() * 250));
        delay = Math.min(delay * 2, 10_000);
      }
    }
  }) as RpcTransport;
}

export function devnetClients(url = process.env.COVER_RPC_URL ?? DEVNET_RPC_URL) {
  const rpc = createSolanaRpcFromTransport(withBackoff(createDefaultRpcTransport({ url })));
  return { rpc, send: (tx: Transaction) => sendAndPoll(rpc, tx) };
}

export type Clients = ReturnType<typeof devnetClients>;

/**
 * Send a signed transaction and poll until it is confirmed (no websocket, so it
 * works in serverless route handlers). Throws on a failed transaction.
 */
export async function sendAndPoll(
  rpc: Rpc<SolanaRpcApi>,
  tx: Transaction,
  timeoutMs = 60_000,
): Promise<Signature> {
  const signature = await rpc
    .sendTransaction(getBase64EncodedWireTransaction(tx), {
      encoding: "base64",
      preflightCommitment: "confirmed",
    })
    .send();
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const { value } = await rpc.getSignatureStatuses([signature]).send();
    const st = value[0];
    if (st?.err)
      throw new Error(
        `transaction ${signature} failed: ${JSON.stringify(st.err, (_, v: unknown) => (typeof v === "bigint" ? v.toString() : v))}`,
      );
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized"))
      return signature;
    await new Promise((r) => setTimeout(r, 1_500));
  }
  throw new Error(`transaction ${signature} not confirmed within ${timeoutMs / 1000}s`);
}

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
  return c.send(tx);
}

// -- demo faucet ---------------------------------------------------------------------------

/**
 * Mint demo USDC (and optionally a little devnet SOL for fees) to a wallet, so a
 * judge can buy cover on devnet. `faucet` is the demo mint's authority.
 */
export async function fundDemoWallet(
  c: Clients,
  input: {
    faucet: KeyPairSigner;
    usdcMint: Address;
    wallet: Address;
    usdc: bigint;
    solLamports?: bigint;
  },
): Promise<{ signature: Signature; ata: Address }> {
  const [ata] = await findAssociatedTokenPda({
    owner: input.wallet,
    mint: input.usdcMint,
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
  });
  const ixs: Instruction[] = [
    getCreateAssociatedTokenIdempotentInstruction({
      payer: input.faucet,
      ata,
      owner: input.wallet,
      mint: input.usdcMint,
    }),
    getMintToInstruction({
      mint: input.usdcMint,
      token: ata,
      mintAuthority: input.faucet,
      amount: input.usdc,
    }),
  ];
  if (input.solLamports && input.solLamports > 0n) {
    ixs.push(
      getTransferSolInstruction({
        source: input.faucet,
        destination: input.wallet,
        amount: lamports(input.solLamports),
      }),
    );
  }
  return { signature: await sendInstructions(c, input.faucet, ixs), ata };
}

/** The faucet signer from COVER_FAUCET_SECRET. */
export const faucetSignerFromEnv = () => signerFromSecret(requireEnv("COVER_FAUCET_SECRET"));
/** The settler signer from COVER_SETTLER_SECRET. */
export const settlerSignerFromEnv = () => signerFromSecret(requireEnv("COVER_SETTLER_SECRET"));
