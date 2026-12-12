import {
  AccountRole,
  getAddressEncoder,
  type AccountMeta,
  type Address,
  type Instruction,
} from "@solana/kit";
import { SYSTEM_PROGRAM_ADDRESS } from "@solana-program/system";
import { TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";

import {
  buyCoverArgsEncoder,
  encodeStock,
  i64Encoder,
  initPoolArgsEncoder,
  instructionDiscriminator,
  u64Encoder,
  type InitPoolArgs,
  type InstructionName,
} from "./codec";
import {
  ED25519_PROGRAM_ADDRESS,
  GAP_COVER_PROGRAM_ADDRESS,
  SYSVAR_INSTRUCTIONS_ADDRESS,
} from "./constants";
import {
  findPolicyPda,
  findPositionPda,
  findPoolPda,
  findProgramDataPda,
  findSeriesPda,
  findVaultPda,
} from "./pda";
import { quoteMessage, type SignedQuote } from "./quote";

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
  return { programAddress: GAP_COVER_PROGRAM_ADDRESS, accounts: metas, data };
}

const u64 = (v: bigint) => Uint8Array.from(u64Encoder.encode(v));
const i64 = (v: bigint) => Uint8Array.from(i64Encoder.encode(v));

/**
 * Ed25519 precompile instruction carrying one signature with all data inline
 * (offsets point into this instruction: index 0xffff), the layout the program
 * expects directly before buy_cover.
 */
export function ed25519VerifyInstruction(
  signer: Address,
  signature: Uint8Array,
  message: Uint8Array,
): Instruction {
  if (signature.length !== 64) throw new Error("ed25519 signature must be 64 bytes");
  const pk = Uint8Array.from(getAddressEncoder().encode(signer));
  const header = new Uint8Array(16);
  const v = new DataView(header.buffer);
  header[0] = 1; // one signature
  const PK = 16;
  const SIG = PK + 32;
  const MSG = SIG + 64;
  [SIG, 0xffff, PK, 0xffff, MSG, message.length, 0xffff].forEach((x, i) =>
    v.setUint16(2 + i * 2, x, true),
  );
  const data = new Uint8Array(MSG + message.length);
  data.set(header, 0);
  data.set(pk, PK);
  data.set(signature, SIG);
  data.set(message, MSG);
  return { programAddress: ED25519_PROGRAM_ADDRESS, accounts: [], data };
}

/** [ed25519 verify, buy_cover]: the two instructions a buyer signs, in order. */
export async function getBuyCoverInstructions(input: {
  quote: SignedQuote;
  usdcMint: Address;
  /** The buyer's USDC token account that pays the premium. */
  source: Address;
}): Promise<Instruction[]> {
  const t = input.quote.terms;
  const message = quoteMessage(t);
  const policy = await findPolicyPda(t.series, t.buyer, t.nonce);
  const vault = await findVaultPda(t.pool);
  const buy = ix(
    "buy_cover",
    [
      [t.buyer, WS],
      [t.pool, W],
      [t.series, W],
      [policy, W],
      [input.usdcMint, R],
      [vault, W],
      [input.source, W],
      [SYSVAR_INSTRUCTIONS_ADDRESS, R],
      [TOKEN_PROGRAM_ADDRESS, R],
      [SYSTEM_PROGRAM_ADDRESS, R],
    ],
    Uint8Array.from(buyCoverArgsEncoder.encode(t)),
  );
  return [ed25519VerifyInstruction(input.quote.signer, input.quote.signature, message), buy];
}

/**
 * Pay a settled (or voided) policy. Anyone may send it; `destination` must be a
 * USDC token account owned by the policy's buyer.
 */
export async function getClaimInstruction(input: {
  claimer: Address;
  pool: Address;
  series: Address;
  policy: Address;
  usdcMint: Address;
  destination: Address;
}): Promise<Instruction> {
  return ix("claim", [
    [input.claimer, RS],
    [input.pool, W],
    [input.series, W],
    [input.policy, W],
    [input.usdcMint, R],
    [await findVaultPda(input.pool), W],
    [input.destination, W],
    [TOKEN_PROGRAM_ADDRESS, R],
  ]);
}

/** Anyone may send this; the policy's rent returns to its buyer. */
export function getExpireInstruction(input: {
  pool: Address;
  series: Address;
  policy: Address;
  buyer: Address;
}): Instruction {
  return ix("expire", [
    [input.pool, W],
    [input.series, W],
    [input.policy, W],
    [input.buyer, W],
  ]);
}

export async function getDepositInstruction(input: {
  owner: Address;
  usdcMint: Address;
  source: Address;
  amount: bigint;
}): Promise<Instruction> {
  const pool = await findPoolPda(input.usdcMint);
  return ix(
    "deposit",
    [
      [input.owner, WS],
      [pool, W],
      [input.usdcMint, R],
      [await findVaultPda(pool), W],
      [input.source, W],
      [await findPositionPda(pool, input.owner), W],
      [TOKEN_PROGRAM_ADDRESS, R],
      [SYSTEM_PROGRAM_ADDRESS, R],
    ],
    u64(input.amount),
  );
}

export async function getWithdrawInstruction(input: {
  owner: Address;
  usdcMint: Address;
  destination: Address;
  shares: bigint;
}): Promise<Instruction> {
  const pool = await findPoolPda(input.usdcMint);
  return ix(
    "withdraw",
    [
      [input.owner, RS],
      [pool, W],
      [input.usdcMint, R],
      [await findVaultPda(pool), W],
      [input.destination, W],
      [await findPositionPda(pool, input.owner), W],
      [TOKEN_PROGRAM_ADDRESS, R],
    ],
    u64(input.shares),
  );
}

// -- admin and settler ---------------------------------------------------------

export async function getInitPoolInstruction(
  input: { admin: Address; usdcMint: Address } & InitPoolArgs,
): Promise<Instruction> {
  const pool = await findPoolPda(input.usdcMint);
  return ix(
    "init_pool",
    [
      [input.admin, WS],
      [input.usdcMint, R],
      [pool, W],
      [await findVaultPda(pool), W],
      [GAP_COVER_PROGRAM_ADDRESS, R],
      [await findProgramDataPda(), R],
      [TOKEN_PROGRAM_ADDRESS, R],
      [SYSTEM_PROGRAM_ADDRESS, R],
    ],
    Uint8Array.from(initPoolArgsEncoder.encode(input)),
  );
}

export function getSetStockCapInstruction(input: {
  admin: Address;
  pool: Address;
  stock: string;
  cap: bigint;
}): Instruction {
  return ix(
    "set_stock_cap",
    [
      [input.admin, RS],
      [input.pool, W],
    ],
    encodeStock(input.stock),
    u64(input.cap),
  );
}

export function getSetRolesInstruction(input: {
  admin: Address;
  pool: Address;
  settler: Address;
  quoteSigner: Address;
}): Instruction {
  const a = getAddressEncoder();
  return ix(
    "set_roles",
    [
      [input.admin, RS],
      [input.pool, W],
    ],
    Uint8Array.from(a.encode(input.settler)),
    Uint8Array.from(a.encode(input.quoteSigner)),
  );
}

export async function getOpenSeriesInstruction(input: {
  admin: Address;
  pool: Address;
  stock: string;
  freezeTs: bigint;
  settleTs: bigint;
}): Promise<{ instruction: Instruction; series: Address }> {
  const series = await findSeriesPda(input.pool, input.stock, input.freezeTs);
  const instruction = ix(
    "open_series",
    [
      [input.admin, WS],
      [input.pool, R],
      [series, W],
      [SYSTEM_PROGRAM_ADDRESS, R],
    ],
    encodeStock(input.stock),
    i64(input.freezeTs),
    i64(input.settleTs),
  );
  return { instruction, series };
}

/** Admin escape hatch, two days after settlement time if the settler never acted. */
export function getVoidSeriesInstruction(input: {
  admin: Address;
  pool: Address;
  series: Address;
}): Instruction {
  return ix("void_series", [
    [input.admin, RS],
    [input.pool, W],
    [input.series, W],
  ]);
}

export function getMarkFreezeInstruction(input: {
  settler: Address;
  pool: Address;
  series: Address;
  referenceClose: bigint;
}): Instruction {
  return ix(
    "mark_freeze",
    [
      [input.settler, RS],
      [input.pool, W],
      [input.series, W],
    ],
    u64(input.referenceClose),
  );
}

export function getSettleSeriesInstruction(input: {
  settler: Address;
  pool: Address;
  series: Address;
  settlementPrice: bigint;
}): Instruction {
  return ix(
    "settle_series",
    [
      [input.settler, RS],
      [input.pool, W],
      [input.series, W],
    ],
    u64(input.settlementPrice),
  );
}
