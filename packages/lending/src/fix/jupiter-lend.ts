// Jupiter Lend fix builders: repay from wallet and add collateral (getOperateIx), and repay
// with collateral (flash borrow debt -> operate repay+withdraw -> Jupiter swap -> flash payback).
import { getOperateIx } from "@jup-ag/lend/borrow";
import { getFlashBorrowIx, getFlashPaybackIx } from "@jup-ag/lend/flashloan";
import {
  PublicKey,
  TransactionInstruction,
  type AddressLookupTableAccount,
  type Connection,
} from "@solana/web3.js";
import BN from "bn.js";
import Decimal from "decimal.js";
import { getJupiterVaults, type JupVault } from "../jupiter/api.js";
import { vaultOraclePrice } from "../jupiter/reader.js";
import { createConnection } from "../rpc.js";
import {
  checkQuote,
  getSwapQuote,
  guardFailure,
  SLIPPAGE_CAP_BPS,
  type GuardResult,
  type RawIx,
  type SwapQuote,
} from "./swap.js";
import { compileLegacyIxsTx, simulateTx } from "./tx.js";
import { FixError, type BuiltFix } from "./types.js";

function toLegacyIx(ix: RawIx): TransactionInstruction {
  return new TransactionInstruction({
    programId: new PublicKey(ix.programId),
    keys: ix.accounts.map((a) => ({
      pubkey: new PublicKey(a.pubkey),
      isSigner: a.isSigner,
      isWritable: a.isWritable,
    })),
    data: Buffer.from(ix.data, "base64"),
  });
}

async function lookupTables(
  conn: Connection,
  addrs: string[],
): Promise<AddressLookupTableAccount[]> {
  const out: AddressLookupTableAccount[] = [];
  for (const a of [...new Set(addrs)]) {
    const r = await conn.getAddressLookupTable(new PublicKey(a));
    if (r.value) out.push(r.value);
  }
  return out;
}

async function vaultById(vaultId: number): Promise<JupVault> {
  const v = (await getJupiterVaults()).find((x) => x.id === vaultId);
  if (!v) throw new FixError(`Jupiter Lend vault ${vaultId} was not found.`);
  return v;
}

async function finish(
  owner: string,
  vaultId: number,
  nftId: number,
  kind: BuiltFix["kind"],
  ixs: TransactionInstruction[],
  luts: AddressLookupTableAccount[],
  extra: Partial<BuiltFix> = {},
): Promise<BuiltFix> {
  const tx = await compileLegacyIxsTx(owner, ixs, luts);
  const simulation = await simulateTx(tx.txBase64);
  return {
    kind,
    protocol: "jupiter",
    loanId: `jup:${vaultId}:${nftId}`,
    owner,
    ...tx,
    simulation,
    guards: [],
    builtAt: new Date().toISOString(),
    ...extra,
  };
}

async function operate(
  conn: Connection,
  owner: string,
  vaultId: number,
  nftId: number,
  colAmount: bigint,
  debtAmount: bigint,
) {
  return getOperateIx({
    vaultId,
    positionId: nftId,
    colAmount: new BN(colAmount.toString()),
    debtAmount: new BN(debtAmount.toString()),
    connection: conn,
    signer: new PublicKey(owner),
    market: "main",
    includeATASetup: true,
  });
}

/** Repay `amountRaw` of the borrow token from the wallet (debt-token raw units). */
export async function buildJupiterRepay(p: {
  vaultId: number;
  nftId: number;
  owner: string;
  amountRaw: string | bigint;
}): Promise<BuiltFix> {
  const conn = createConnection();
  const v = await vaultById(p.vaultId);
  const r = await operate(conn, p.owner, p.vaultId, p.nftId, 0n, -BigInt(p.amountRaw.toString()));
  const amt = new Decimal(p.amountRaw.toString()).div(new Decimal(10).pow(v.borrowToken.decimals));
  return finish(
    p.owner,
    p.vaultId,
    p.nftId,
    "repay-from-wallet",
    r.ixs,
    r.addressLookupTableAccounts,
    {
      summary: `Repay ${amt.toString()} ${v.borrowToken.symbol} from the wallet`,
    },
  );
}

/** Add `amountRaw` of the vault's collateral token (collateral raw units). */
export async function buildJupiterAddCollateral(p: {
  vaultId: number;
  nftId: number;
  owner: string;
  amountRaw: string | bigint;
}): Promise<BuiltFix> {
  const conn = createConnection();
  const v = await vaultById(p.vaultId);
  const r = await operate(conn, p.owner, p.vaultId, p.nftId, BigInt(p.amountRaw.toString()), 0n);
  const amt = new Decimal(p.amountRaw.toString()).div(new Decimal(10).pow(v.supplyToken.decimals));
  return finish(
    p.owner,
    p.vaultId,
    p.nftId,
    "add-collateral",
    r.ixs,
    r.addressLookupTableAccounts,
    {
      summary: `Add ${amt.toString()} ${v.supplyToken.symbol} as collateral`,
    },
  );
}

/**
 * Repay `repayAmount` (borrow-token units) by selling collateral in one transaction, with the same
 * swap guards as Kamino (50 bps slippage cap, 2% impact, 1.5% from shadow, 20 s quote age).
 */
export async function buildJupiterRepayWithCollateral(p: {
  vaultId: number;
  nftId: number;
  owner: string;
  repayAmount: string;
  shadowPricePerShare?: string;
  collateralMultiplier?: string;
}): Promise<BuiltFix> {
  const conn = createConnection();
  const v = await vaultById(p.vaultId);
  const debtRaw = BigInt(
    new Decimal(p.repayAmount).mul(new Decimal(10).pow(v.borrowToken.decimals)).floor().toFixed(0),
  );
  if (debtRaw <= 0n) throw new FixError("Enter an amount to repay.");
  const colScale = new Decimal(10).pow(v.supplyToken.decimals);
  const debtScale = new Decimal(10).pow(v.borrowToken.decimals);

  // Size the collateral to sell: first estimate at the oracle price, then rescale to the quote so the
  // minimum output (after the 50 bps slippage cap) still covers the flash loan.
  const quoteFor = (amountRaw: bigint) =>
    getSwapQuote({
      inputMint: v.supplyToken.address,
      outputMint: v.borrowToken.address,
      amountRaw,
      taker: p.owner,
      slippageBps: SLIPPAGE_CAP_BPS,
      maxAccounts: 24,
    });
  const est = BigInt(
    new Decimal(p.repayAmount).div(vaultOraclePrice(v)).mul(1.01).mul(colScale).ceil().toFixed(0),
  );
  const q0 = await quoteFor(est);
  const minOutPerIn = new Decimal(q0.minOutAmountRaw).div(q0.inAmountRaw);
  const colRaw = BigInt(
    new Decimal(debtRaw.toString()).div(minOutPerIn).mul(1.002).ceil().toFixed(0),
  );
  let quote: SwapQuote = await quoteFor(colRaw);
  if (BigInt(quote.minOutAmountRaw) < debtRaw) {
    throw new FixError(
      "The swap would not return enough to repay the flash loan at current depth. Try a smaller amount.",
    );
  }
  const guards: GuardResult[] = checkQuote({
    quote,
    inputDecimals: v.supplyToken.decimals,
    outputDecimals: v.borrowToken.decimals,
    ...(p.shadowPricePerShare
      ? {
          shadowPricePerShare: p.shadowPricePerShare,
          inputMultiplier: p.collateralMultiplier ?? "1",
        }
      : {}),
  });
  const fail = guardFailure(guards);
  if (fail) throw new FixError(fail, guards);

  const signer = new PublicKey(p.owner);
  const asset = new PublicKey(v.borrowToken.address);
  const amount = new BN(debtRaw.toString());
  const borrowIx = await getFlashBorrowIx({
    connection: conn,
    signer,
    amount,
    asset,
    market: "main",
  });
  const op = await operate(conn, p.owner, p.vaultId, p.nftId, -colRaw, -debtRaw);
  const b = quote.build;
  const swapIxs = [
    ...b.setupInstructions,
    b.swapInstruction,
    ...(b.cleanupInstruction ? [b.cleanupInstruction] : []),
  ].map(toLegacyIx);
  const paybackIx = await getFlashPaybackIx({
    connection: conn,
    signer,
    amount,
    asset,
    market: "main",
  });
  const luts = [
    ...op.addressLookupTableAccounts,
    ...(await lookupTables(conn, Object.keys(b.addressesByLookupTableAddress))),
  ];
  quote = { ...quote };
  return finish(
    p.owner,
    p.vaultId,
    p.nftId,
    "repay-with-collateral",
    [borrowIx, ...op.ixs, ...swapIxs, paybackIx],
    luts,
    {
      summary: `Sell ${new Decimal(colRaw.toString()).div(colScale).toFixed(6)} ${v.supplyToken.symbol} to repay ${new Decimal(debtRaw.toString()).div(debtScale).toString()} ${v.borrowToken.symbol}`,
      guards,
      quote: {
        inAmountRaw: quote.inAmountRaw,
        outAmountRaw: quote.outAmountRaw,
        minOutAmountRaw: quote.minOutAmountRaw,
        priceImpact: quote.priceImpact,
        route: quote.route,
        quotedAt: quote.quotedAt,
      },
    },
  );
}
