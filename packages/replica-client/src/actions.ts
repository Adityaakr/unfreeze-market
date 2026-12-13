// What a borrower signs on devnet: open a replica position, and the three fixes.
// Browser-safe; every builder returns instructions for the owner's wallet to sign.
import {
  createNoopSigner,
  type Address,
  type Instruction,
  type TransactionSigner,
} from "@solana/kit";
import {
  findAssociatedTokenPda,
  getCreateAssociatedTokenIdempotentInstruction,
  TOKEN_2022_PROGRAM_ADDRESS,
} from "@solana-program/token-2022";
import { TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";

import type { Market, Reserve } from "./codec";
import {
  getBorrowInstruction,
  getDepositInstruction,
  getInitObligationInstruction,
  getRepayInstruction,
  getRepayWithCollateralInstruction,
} from "./instructions";
import { findObligationPda } from "./pda";
import type { WithAddress } from "./read";

export async function ata(owner: Address, mint: Address, tokenProgram: Address): Promise<Address> {
  const [a] = await findAssociatedTokenPda({ owner, mint, tokenProgram });
  return a;
}

/** `payer` is an address (an unsigned transaction for a wallet) or the signer that will sign it. */
export async function createAtaIx(
  payer: Address | TransactionSigner,
  owner: Address,
  mint: Address,
  tokenProgram: Address,
): Promise<Instruction> {
  return getCreateAssociatedTokenIdempotentInstruction({
    payer: typeof payer === "string" ? createNoopSigner(payer) : payer,
    ata: await ata(owner, mint, tokenProgram),
    owner,
    mint,
    tokenProgram,
  });
}

const feedsOf = (m: Market) => m.reserves.map((r) => r.feed);

function reserve(m: Market, slot: number): Reserve & { slot: number } {
  const r = m.reserves.find((x) => x.slot === slot);
  if (!r) throw new Error(`market has no reserve in slot ${slot}`);
  return r;
}

/**
 * Open (or add to) a loan: create the owner's token accounts, the obligation if it is new,
 * deposit `collateralRaw` of one reserve and borrow `borrow` USDC base units.
 */
export async function openPositionInstructions(i: {
  owner: Address;
  market: WithAddress<Market>;
  slot: number;
  collateralRaw: bigint;
  borrow: bigint;
  seed?: number;
  obligationExists: boolean;
}): Promise<{ instructions: Instruction[]; obligation: Address }> {
  const m = i.market;
  const r = reserve(m, i.slot);
  const seed = i.seed ?? 0;
  const obligation = await findObligationPda(m.address, i.owner, seed);
  const userColl = await ata(i.owner, r.mint, r.tokenProgram);
  const userUsdc = await ata(i.owner, m.quoteMint, m.quoteTokenProgram);
  const ixs: Instruction[] = [
    await createAtaIx(i.owner, i.owner, r.mint, r.tokenProgram),
    await createAtaIx(i.owner, i.owner, m.quoteMint, m.quoteTokenProgram),
  ];
  if (!i.obligationExists)
    ixs.push(
      getInitObligationInstruction({
        payer: i.owner,
        owner: i.owner,
        market: m.address,
        obligation,
        seed,
      }),
    );
  if (i.collateralRaw > 0n)
    ixs.push(
      getDepositInstruction({
        owner: i.owner,
        market: m.address,
        obligation,
        mint: r.mint,
        vault: r.vault,
        userToken: userColl,
        tokenProgram: r.tokenProgram,
        slot: i.slot,
        amount: i.collateralRaw,
      }),
    );
  if (i.borrow > 0n)
    ixs.push(
      getBorrowInstruction({
        owner: i.owner,
        market: m.address,
        obligation,
        quoteMint: m.quoteMint,
        liquidityVault: m.liquidityVault,
        userToken: userUsdc,
        tokenProgram: m.quoteTokenProgram,
        amount: i.borrow,
        feeds: feedsOf(m),
      }),
    );
  return { instructions: ixs, obligation };
}

export type ReplicaFixKind = "repay-from-wallet" | "repay-with-collateral" | "add-collateral";

export async function fixInstructions(i: {
  kind: ReplicaFixKind;
  owner: Address;
  market: WithAddress<Market>;
  obligation: Address;
  /** repay-from-wallet: USDC base units. add-collateral / repay-with-collateral: raw collateral. */
  amount: bigint;
  slot?: number;
  /** repay-with-collateral: least debt the sale must cancel (slippage guard). */
  minRepay?: bigint;
}): Promise<Instruction[]> {
  const m = i.market;
  if (i.kind === "repay-from-wallet")
    return [
      getRepayInstruction({
        payer: i.owner,
        market: m.address,
        obligation: i.obligation,
        quoteMint: m.quoteMint,
        liquidityVault: m.liquidityVault,
        userToken: await ata(i.owner, m.quoteMint, m.quoteTokenProgram),
        tokenProgram: m.quoteTokenProgram,
        amount: i.amount,
      }),
    ];
  const r = reserve(m, i.slot ?? 0);
  if (i.kind === "add-collateral")
    return [
      getDepositInstruction({
        owner: i.owner,
        market: m.address,
        obligation: i.obligation,
        mint: r.mint,
        vault: r.vault,
        userToken: await ata(i.owner, r.mint, r.tokenProgram),
        tokenProgram: r.tokenProgram,
        slot: r.slot,
        amount: i.amount,
      }),
    ];
  return [
    getRepayWithCollateralInstruction({
      owner: i.owner,
      market: m.address,
      obligation: i.obligation,
      slot: r.slot,
      collateralAmount: i.amount,
      minRepay: i.minRepay ?? 1n,
      feeds: feedsOf(m),
    }),
  ];
}

export { TOKEN_2022_PROGRAM_ADDRESS, TOKEN_PROGRAM_ADDRESS };
