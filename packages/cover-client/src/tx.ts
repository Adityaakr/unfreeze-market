import {
  appendTransactionMessageInstructions,
  compileTransaction,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  type Address,
  type Instruction,
} from "@solana/kit";
import { findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";

import { getBuyCoverInstructions, getClaimInstruction } from "./instructions";
import type { SignedQuote } from "./quote";
import type { CoverRpc } from "./read";

/**
 * An unsigned legacy transaction for `feePayer`'s wallet, as base64 wire bytes.
 * Any wallet can sign it (wallet-standard signTransaction, or
 * VersionedTransaction.deserialize with web3.js wallet adapters).
 */
export async function buildUnsignedTransaction(
  rpc: CoverRpc,
  feePayer: Address,
  instructions: Instruction[],
): Promise<string> {
  const { value: blockhash } = await rpc.getLatestBlockhash({ commitment: "confirmed" }).send();
  const message = pipe(
    createTransactionMessage({ version: "legacy" }),
    (m) => setTransactionMessageFeePayer(feePayer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
    (m) => appendTransactionMessageInstructions(instructions, m),
  );
  return getBase64EncodedWireTransaction(compileTransaction(message));
}

/** The buyer's purchase: ed25519 quote check + buy_cover, paid from their USDC ATA. */
export async function buildBuyCoverTransaction(
  rpc: CoverRpc,
  quote: SignedQuote,
  usdcMint: Address,
): Promise<string> {
  const buyer = quote.terms.buyer;
  const [source] = await findAssociatedTokenPda({
    owner: buyer,
    mint: usdcMint,
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
  });
  const ixs = await getBuyCoverInstructions({ quote, usdcMint, source });
  return buildUnsignedTransaction(rpc, buyer, ixs);
}

/** Claim a settled in-the-money policy into the buyer's USDC ATA (the keeper usually does this first). */
export async function buildClaimTransaction(
  rpc: CoverRpc,
  input: { buyer: Address; pool: Address; series: Address; policy: Address; usdcMint: Address },
): Promise<string> {
  const [destination] = await findAssociatedTokenPda({
    owner: input.buyer,
    mint: input.usdcMint,
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
  });
  return buildUnsignedTransaction(rpc, input.buyer, [
    await getClaimInstruction({ ...input, claimer: input.buyer, destination }),
  ]);
}
