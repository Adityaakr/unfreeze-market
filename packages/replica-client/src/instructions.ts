import { AccountRole, type AccountMeta, type Address, type Instruction } from "@solana/kit";
import { SYSTEM_PROGRAM_ADDRESS } from "@solana-program/system";

import {
  encodeBool,
  encodeMarketParams,
  encodeProtocol,
  encodeReserveParams,
  encodeSymbol,
  encodeU64,
  encodeU8,
  i64Encoder,
  instructionDiscriminator,
  type InstructionName,
  type MarketParams,
  type Protocol,
  type ReserveParams,
} from "./codec";
import { REPLICA_LENDING_PROGRAM_ADDRESS } from "./constants";
import { findCollateralVaultPda, findFeedPda, findLiquidityVaultPda, findMarketPda } from "./pda";

const W = AccountRole.WRITABLE;
const R = AccountRole.READONLY;
const WS = AccountRole.WRITABLE_SIGNER;
const RS = AccountRole.READONLY_SIGNER;

function ix(
  name: InstructionName,
  accounts: [Address, AccountRole][],
  ...args: Uint8Array[]
): Instruction {
  const parts = [instructionDiscriminator(name), ...args];
  const data = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    data.set(p, o);
    o += p.length;
  }
  const metas: AccountMeta[] = accounts.map(([address, role]) => ({ address, role }));
  return { programAddress: REPLICA_LENDING_PROGRAM_ADDRESS, accounts: metas, data };
}

/** Price feeds go last, read-only, so the program can value every collateral leg. */
function withFeeds(i: Instruction, feeds: Address[]): Instruction {
  return {
    ...i,
    accounts: [...(i.accounts ?? []), ...feeds.map((address) => ({ address, role: R }))],
  };
}

export async function getInitMarketInstruction(i: {
  admin: Address;
  id: number;
  protocol: Protocol;
  quoteMint: Address;
  quoteTokenProgram: Address;
  params: MarketParams;
}): Promise<Instruction> {
  const market = await findMarketPda(i.admin, i.id);
  return ix(
    "init_market",
    [
      [i.admin, WS],
      [i.quoteMint, R],
      [market, W],
      [await findLiquidityVaultPda(market), W],
      [i.quoteTokenProgram, R],
      [SYSTEM_PROGRAM_ADDRESS, R],
    ],
    encodeU8(i.id),
    encodeProtocol(i.protocol),
    encodeMarketParams(i.params),
  );
}

export const getSetMarketInstruction = (i: {
  admin: Address;
  market: Address;
  params: MarketParams;
}) =>
  ix(
    "set_market",
    [
      [i.admin, RS],
      [i.market, W],
    ],
    encodeMarketParams(i.params),
  );

export async function getAddReserveInstruction(i: {
  admin: Address;
  market: Address;
  mint: Address;
  tokenProgram: Address;
  slot: number;
  symbol: string;
  params: ReserveParams;
  /** USD per protocol unit x 1e8. */
  price: bigint;
}): Promise<Instruction> {
  return ix(
    "add_reserve",
    [
      [i.admin, WS],
      [i.market, W],
      [i.mint, R],
      [await findFeedPda(i.market, i.mint), W],
      [await findCollateralVaultPda(i.market, i.mint), W],
      [i.tokenProgram, R],
      [SYSTEM_PROGRAM_ADDRESS, R],
    ],
    encodeU8(i.slot),
    encodeSymbol(i.symbol),
    encodeReserveParams(i.params),
    encodeU64(i.price),
  );
}

export const getSetReserveInstruction = (i: {
  admin: Address;
  market: Address;
  slot: number;
  params: ReserveParams;
}) =>
  ix(
    "set_reserve",
    [
      [i.admin, RS],
      [i.market, W],
    ],
    encodeU8(i.slot),
    encodeReserveParams(i.params),
  );

export const getPostPriceInstruction = (i: {
  keeper: Address;
  market: Address;
  feed: Address;
  price: bigint;
  marketOpen: boolean;
  /** Unix seconds the source oracle's price last changed; 0 = unknown. */
  sourceChangeTs?: bigint;
}) =>
  ix(
    "post_price",
    [
      [i.keeper, RS],
      [i.market, R],
      [i.feed, W],
    ],
    encodeU64(i.price),
    encodeBool(i.marketOpen),
    Uint8Array.from(i64Encoder.encode(i.sourceChangeTs ?? 0n)),
  );

export const getInitObligationInstruction = (i: {
  payer: Address;
  owner: Address;
  market: Address;
  obligation: Address;
  seed: number;
}) =>
  ix(
    "init_obligation",
    [
      [i.payer, WS],
      [i.owner, RS],
      [i.market, R],
      [i.obligation, W],
      [SYSTEM_PROGRAM_ADDRESS, R],
    ],
    encodeU8(i.seed),
  );

export interface CollateralAccounts {
  owner: Address;
  market: Address;
  obligation: Address;
  mint: Address;
  vault: Address;
  userToken: Address;
  tokenProgram: Address;
}

const collateralMetas = (i: CollateralAccounts): [Address, AccountRole][] => [
  [i.owner, RS],
  [i.market, W],
  [i.obligation, W],
  [i.mint, R],
  [i.vault, W],
  [i.userToken, W],
  [i.tokenProgram, R],
];

export const getDepositInstruction = (i: CollateralAccounts & { slot: number; amount: bigint }) =>
  ix("deposit", collateralMetas(i), encodeU8(i.slot), encodeU64(i.amount));

export const getWithdrawInstruction = (
  i: CollateralAccounts & { slot: number; amount: bigint; feeds: Address[] },
) => withFeeds(ix("withdraw", collateralMetas(i), encodeU8(i.slot), encodeU64(i.amount)), i.feeds);

export interface DebtAccounts {
  market: Address;
  obligation: Address;
  quoteMint: Address;
  liquidityVault: Address;
  userToken: Address;
  tokenProgram: Address;
}

export const getBorrowInstruction = (
  i: DebtAccounts & { owner: Address; amount: bigint; feeds: Address[] },
) =>
  withFeeds(
    ix(
      "borrow",
      [
        [i.owner, RS],
        [i.market, W],
        [i.obligation, W],
        [i.quoteMint, R],
        [i.liquidityVault, W],
        [i.userToken, W],
        [i.tokenProgram, R],
      ],
      encodeU64(i.amount),
    ),
    i.feeds,
  );

export const getRepayInstruction = (i: DebtAccounts & { payer: Address; amount: bigint }) =>
  ix(
    "repay",
    [
      [i.payer, RS],
      [i.market, W],
      [i.obligation, W],
      [i.quoteMint, R],
      [i.liquidityVault, W],
      [i.userToken, W],
      [i.tokenProgram, R],
    ],
    encodeU64(i.amount),
  );

export const getRepayWithCollateralInstruction = (i: {
  owner: Address;
  market: Address;
  obligation: Address;
  slot: number;
  collateralAmount: bigint;
  minRepay: bigint;
  feeds: Address[];
}) =>
  withFeeds(
    ix(
      "repay_with_collateral",
      [
        [i.owner, RS],
        [i.market, W],
        [i.obligation, W],
      ],
      encodeU8(i.slot),
      encodeU64(i.collateralAmount),
      encodeU64(i.minRepay),
    ),
    i.feeds,
  );

export const getLiquidateInstruction = (i: {
  liquidator: Address;
  market: Address;
  obligation: Address;
  collateralMint: Address;
  collateralVault: Address;
  liquidatorCollateral: Address;
  quoteMint: Address;
  liquidityVault: Address;
  liquidatorQuote: Address;
  collateralTokenProgram: Address;
  quoteTokenProgram: Address;
  slot: number;
  repayAmount: bigint;
  feeds: Address[];
}) =>
  withFeeds(
    ix(
      "liquidate",
      [
        [i.liquidator, RS],
        [i.market, W],
        [i.obligation, W],
        [i.collateralMint, R],
        [i.collateralVault, W],
        [i.liquidatorCollateral, W],
        [i.quoteMint, R],
        [i.liquidityVault, W],
        [i.liquidatorQuote, W],
        [i.collateralTokenProgram, R],
        [i.quoteTokenProgram, R],
      ],
      encodeU8(i.slot),
      encodeU64(i.repayAmount),
    ),
    i.feeds,
  );
