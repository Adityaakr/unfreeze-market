// Kamino fix builders: repay from wallet, add collateral, and repay with collateral
// (getRepayWithCollIxs: flash borrow, repay, withdraw, Jupiter swap, flash repay, one transaction).
import {
  address,
  AccountRole,
  createNoopSigner,
  fetchAddressesForLookupTables,
  none,
  type Address,
  type Instruction,
} from "@solana/kit";
import { fetchAllAddressLookupTable } from "@solana-program/address-lookup-table";
import {
  getCurrentLedgerInstant,
  getRepayWithCollIxs,
  KaminoAction,
  type KaminoMarket,
  type KaminoObligation,
  type SwapInputs,
  type SwapQuote as KSwapQuote,
} from "@kamino-finance/klend-sdk";
import Decimal from "decimal.js";
import { KAMINO_STOCK_MARKETS } from "../config.js";
import { loadKaminoMarket } from "../kamino/reader.js";
import { createRpc, type KitRpc } from "../rpc.js";
import {
  checkQuote,
  getSwapQuote,
  guardFailure,
  SLIPPAGE_CAP_BPS,
  type GuardResult,
  type RawIx,
  type SwapQuote,
} from "./swap.js";
import { compileKitTx, simulateTx } from "./tx.js";
import type { BuiltFix } from "./types.js";
import { FixError } from "./types.js";

function toKitIx(ix: RawIx): Instruction {
  return {
    programAddress: address(ix.programId),
    accounts: ix.accounts.map((a) => ({
      address: address(a.pubkey),
      role: a.isSigner
        ? a.isWritable
          ? AccountRole.WRITABLE_SIGNER
          : AccountRole.READONLY_SIGNER
        : a.isWritable
          ? AccountRole.WRITABLE
          : AccountRole.READONLY,
    })),
    data: Uint8Array.from(Buffer.from(ix.data, "base64")),
  };
}

async function marketLookupTables(
  market: KaminoMarket,
  rpc: KitRpc,
): Promise<Record<string, string[]>> {
  const lut = KAMINO_STOCK_MARKETS.find(
    (m) => m.address === market.getAddress().toString(),
  )?.lookupTable;
  if (!lut) return {};
  const got = await fetchAddressesForLookupTables([address(lut)], rpc as never);
  return Object.fromEntries(Object.entries(got).map(([k, v]) => [k, v.map(String)]));
}

interface KaminoCtx {
  rpc: KitRpc;
  market: KaminoMarket;
  obligation: KaminoObligation;
  owner: Address;
}

async function context(
  marketAddress: string,
  obligationAddress: string,
  rpc = createRpc(),
): Promise<KaminoCtx> {
  const market = await loadKaminoMarket(marketAddress, rpc, 0);
  const obligation = await market.getObligationByAddress(address(obligationAddress));
  if (!obligation) throw new FixError("The loan was not found on chain. It may have been closed.");
  return { rpc, market, obligation, owner: obligation.state.owner };
}

function reserveByMint(market: KaminoMarket, mint: string) {
  const r = [...market.reserves.values()].find((x) => x.getLiquidityMint().toString() === mint);
  if (!r) throw new FixError(`This market has no reserve for mint ${mint}.`);
  return r;
}

async function finish(
  ctx: KaminoCtx,
  kind: BuiltFix["kind"],
  ixs: Instruction[],
  luts: Record<string, string[]>,
  extra: Partial<BuiltFix> = {},
): Promise<BuiltFix> {
  const tx = await compileKitTx(ctx.owner.toString(), ixs, luts);
  const simulation = await simulateTx(tx.txBase64);
  return {
    kind,
    protocol: "kamino",
    loanId: ctx.obligation.obligationAddress.toString(),
    owner: ctx.owner.toString(),
    ...tx,
    simulation,
    guards: [],
    builtAt: new Date().toISOString(),
    ...extra,
  };
}

/** Repay `amountRaw` of the debt token from the wallet. */
export async function buildKaminoRepay(p: {
  market: string;
  obligation: string;
  debtMint: string;
  amountRaw: string | bigint;
}): Promise<BuiltFix> {
  const ctx = await context(p.market, p.obligation);
  const reserve = reserveByMint(ctx.market, p.debtMint);
  const action = await KaminoAction.buildRepayTxns({
    kaminoMarket: ctx.market,
    amount: p.amountRaw.toString(),
    reserveAddress: reserve.address,
    owner: createNoopSigner(ctx.owner),
    obligation: ctx.obligation,
    useV2Ixs: true,
    scopeRefreshConfig: undefined,
    currentLedgerInstant: await getCurrentLedgerInstant(ctx.rpc as never),
    includeAtaIxs: true,
  });
  return finish(
    ctx,
    "repay-from-wallet",
    KaminoAction.actionToIxs(action),
    await marketLookupTables(ctx.market, ctx.rpc),
    {
      summary: `Repay ${new Decimal(p.amountRaw.toString()).div(reserve.getMintFactor()).toString()} ${reserve.symbol} from the wallet`,
    },
  );
}

/** Deposit `amountRaw` more collateral into the loan. */
export async function buildKaminoAddCollateral(p: {
  market: string;
  obligation: string;
  collateralMint: string;
  amountRaw: string | bigint;
}): Promise<BuiltFix> {
  const ctx = await context(p.market, p.obligation);
  const reserve = reserveByMint(ctx.market, p.collateralMint);
  const action = await KaminoAction.buildDepositTxns({
    kaminoMarket: ctx.market,
    amount: p.amountRaw.toString(),
    reserveAddress: reserve.address,
    owner: createNoopSigner(ctx.owner),
    obligation: ctx.obligation,
    useV2Ixs: true,
    scopeRefreshConfig: undefined,
    currentLedgerInstant: await getCurrentLedgerInstant(ctx.rpc as never),
    includeAtaIxs: true,
  });
  return finish(
    ctx,
    "add-collateral",
    KaminoAction.actionToIxs(action),
    await marketLookupTables(ctx.market, ctx.rpc),
    {
      summary: `Add ${new Decimal(p.amountRaw.toString()).div(reserve.getMintFactor()).toString()} ${reserve.symbol} as collateral`,
    },
  );
}

/**
 * Repay `repayAmount` (debt-token units) by selling collateral inside one transaction.
 * Guards: slippage capped at 50 bps; refuses >2% price impact, or a quote >1.5% from
 * `shadowPricePerShare` when given; re-quotes quotes older than 20 s.
 */
export async function buildKaminoRepayWithCollateral(p: {
  market: string;
  obligation: string;
  debtMint: string;
  collateralMint: string;
  repayAmount: string;
  shadowPricePerShare?: string;
  collateralMultiplier?: string;
}): Promise<BuiltFix> {
  const ctx = await context(p.market, p.obligation);
  const debt = reserveByMint(ctx.market, p.debtMint);
  const coll = reserveByMint(ctx.market, p.collateralMint);
  const owner = ctx.owner.toString();
  let lastQuote: SwapQuote | null = null;
  let guards: GuardResult[] = [];

  const quoteFor = async (inputs: SwapInputs, klendAccounts: Address[]) => {
    const q = await getSwapQuote({
      inputMint: inputs.inputMint.toString(),
      outputMint: inputs.outputMint.toString(),
      amountRaw: inputs.inputAmountLamports.floor().toFixed(0),
      taker: owner,
      slippageBps: SLIPPAGE_CAP_BPS,
      maxAccounts: Math.max(16, 60 - klendAccounts.length),
    });
    guards = checkQuote({
      quote: q,
      inputDecimals: coll.stats.decimals,
      outputDecimals: debt.stats.decimals,
      ...(p.shadowPricePerShare
        ? {
            shadowPricePerShare: p.shadowPricePerShare,
            inputMultiplier: p.collateralMultiplier ?? "1",
          }
        : {}),
    });
    const fail = guardFailure(guards);
    if (fail) throw new FixError(fail, guards);
    lastQuote = q;
    return q;
  };

  const res = await getRepayWithCollIxs<SwapQuote>({
    kaminoMarket: ctx.market,
    debtReserveAddress: debt.address,
    collReserveAddress: coll.address,
    owner: createNoopSigner(ctx.owner),
    obligation: ctx.obligation,
    referrer: none(),
    currentLedgerInstant: await getCurrentLedgerInstant(ctx.rpc as never),
    repayAmount: new Decimal(p.repayAmount),
    isClosingPosition: false,
    scopeRefreshIx: [],
    useV2Ixs: true,
    slippagePct: new Decimal(SLIPPAGE_CAP_BPS).div(100),
    logger: () => {},
    quoter: async (inputs, klendAccounts): Promise<KSwapQuote<SwapQuote>> => {
      const q = await quoteFor(inputs, klendAccounts);
      const inAmt = new Decimal(q.inAmountRaw).div(coll.getMintFactor());
      const outAmt = new Decimal(q.outAmountRaw).div(debt.getMintFactor());
      return { priceAInB: outAmt.div(inAmt), quoteResponse: q };
    },
    swapper: async (inputs, klendAccounts, quote) => {
      // The SDK sizes the final swap; quote that exact amount (re-quotes if the first is >20 s old).
      const q = await quoteFor(inputs, klendAccounts);
      const b = q.build;
      const ixs = [
        ...b.setupInstructions,
        b.swapInstruction,
        ...(b.cleanupInstruction ? [b.cleanupInstruction] : []),
      ].map(toKitIx);
      const lookupTables = await fetchAllAddressLookupTable(
        ctx.rpc as never,
        Object.keys(b.addressesByLookupTableAddress).map((a) => address(a)),
      );
      return [
        {
          preActionIxs: [],
          swapIxs: ixs,
          lookupTables,
          quote: { priceAInB: quote.priceAInB, quoteResponse: q },
        },
      ];
    },
  });
  const first = res[0];
  if (!first) throw new FixError("No repay-with-collateral route was found for this loan.");
  const luts = await marketLookupTables(ctx.market, ctx.rpc);
  for (const t of first.lookupTables) luts[t.address.toString()] = t.data.addresses.map(String);
  const q = lastQuote as SwapQuote | null;
  return finish(ctx, "repay-with-collateral", first.ixs, luts, {
    summary: `Sell ${new Decimal(first.swapInputs.inputAmountLamports).div(coll.getMintFactor()).toFixed(6)} ${coll.symbol} to repay ${p.repayAmount} ${debt.symbol}`,
    guards,
    ...(q
      ? {
          quote: {
            inAmountRaw: q.inAmountRaw,
            outAmountRaw: q.outAmountRaw,
            minOutAmountRaw: q.minOutAmountRaw,
            priceImpact: q.priceImpact,
            route: q.route,
            quotedAt: q.quotedAt,
          },
        }
      : {}),
    flashLoanFee: first.flashLoanInfo.flashLoanFee.toString(),
  });
}
