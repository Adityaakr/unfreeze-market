// Borsh layouts of the gap-cover accounts and instruction arguments, written
// against programs/gap-cover/idl/gap_cover.json (test/codec.test.ts checks the
// field order against the IDL).
import {
  fixDecoderSize,
  fixEncoderSize,
  getAddressDecoder,
  getAddressEncoder,
  getArrayDecoder,
  getBooleanDecoder,
  getBytesDecoder,
  getBytesEncoder,
  getI64Decoder,
  getI64Encoder,
  getStructDecoder,
  getStructEncoder,
  getU16Decoder,
  getU16Encoder,
  getU32Decoder,
  getU64Decoder,
  getU64Encoder,
  getU8Decoder,
  type Address,
  type ReadonlyUint8Array,
} from "@solana/kit";

import idl from "./idl/gap_cover.json" with { type: "json" };

export type InstructionName =
  | "init_pool"
  | "set_roles"
  | "set_stock_cap"
  | "deposit"
  | "withdraw"
  | "open_series"
  | "mark_freeze"
  | "settle_series"
  | "void_series"
  | "buy_cover"
  | "claim"
  | "expire";
export type AccountName = "Pool" | "Series" | "Policy" | "UnderwriterPosition";

function disc(list: { name: string; discriminator: number[] }[], name: string): Uint8Array {
  const found = list.find((x) => x.name === name);
  if (!found) throw new Error(`gap_cover IDL has no ${name}`);
  return Uint8Array.from(found.discriminator);
}

export const instructionDiscriminator = (name: InstructionName): Uint8Array =>
  disc(idl.instructions, name);
export const accountDiscriminator = (name: AccountName): Uint8Array => disc(idl.accounts, name);

const bytes8Enc = fixEncoderSize(getBytesEncoder(), 8);
const bytes8Dec = fixDecoderSize(getBytesDecoder(), 8);

// -- stock tickers -------------------------------------------------------------

/** "NVDA" -> 8 bytes, ASCII, zero padded. */
export function encodeStock(ticker: string): Uint8Array {
  const t = ticker.trim().toUpperCase();
  if (!/^[A-Z0-9.]{1,8}$/.test(t)) throw new Error(`bad ticker ${ticker}`);
  const out = new Uint8Array(8);
  out.set(new TextEncoder().encode(t));
  return out;
}

export function decodeStock(b: ReadonlyUint8Array): string {
  let end = b.indexOf(0);
  if (end < 0) end = b.length;
  return new TextDecoder().decode(b.slice(0, end));
}

// -- instruction args ----------------------------------------------------------

export interface BuyCoverArgs {
  notional: bigint;
  strikeBps: number;
  widthBps: number;
  premium: bigint;
  expiry: bigint;
  nonce: bigint;
}

export const buyCoverArgsEncoder = getStructEncoder([
  ["notional", getU64Encoder()],
  ["strikeBps", getU16Encoder()],
  ["widthBps", getU16Encoder()],
  ["premium", getU64Encoder()],
  ["expiry", getI64Encoder()],
  ["nonce", getU64Encoder()],
]);

export interface InitPoolArgs {
  settler: Address;
  quoteSigner: Address;
  lockupSecs: bigint;
  claimWindowSecs: bigint;
}

export const initPoolArgsEncoder = getStructEncoder([
  ["settler", getAddressEncoder()],
  ["quoteSigner", getAddressEncoder()],
  ["lockupSecs", getI64Encoder()],
  ["claimWindowSecs", getI64Encoder()],
]);

export const u64Encoder = getU64Encoder();
export const i64Encoder = getI64Encoder();
export const addressEncoder = getAddressEncoder();
export const stockEncoder = bytes8Enc;

// -- accounts ------------------------------------------------------------------

export interface StockCap {
  stock: string;
  cap: bigint;
  exposure: bigint;
}

export interface Pool {
  admin: Address;
  settler: Address;
  quoteSigner: Address;
  usdcMint: Address;
  vault: Address;
  capital: bigint;
  totalShares: bigint;
  locked: bigint;
  /** Series frozen, or settled/void with unresolved policies; deposits and withdrawals need 0. */
  activeSeries: number;
  lockupSecs: bigint;
  claimWindowSecs: bigint;
  /** Listed stocks only (empty slots dropped). */
  caps: StockCap[];
  bump: number;
  vaultBump: number;
}

export type SeriesStatus = "open" | "frozen" | "settled" | "void";

export interface Series {
  pool: Address;
  stock: string;
  freezeTs: bigint;
  settleTs: bigint;
  referenceClose: bigint;
  settlementPrice: bigint;
  status: SeriesStatus;
  settledAt: bigint;
  policies: number;
  totalNotional: bigint;
  totalPremium: bigint;
  locked: bigint;
  paid: bigint;
  bump: number;
}

export interface Policy {
  pool: Address;
  series: Address;
  buyer: Address;
  nonce: bigint;
  notional: bigint;
  strikeBps: number;
  widthBps: number;
  premium: bigint;
  maxPayout: bigint;
  claimed: boolean;
  payout: bigint;
  boughtAt: bigint;
  bump: number;
}

export interface UnderwriterPosition {
  pool: Address;
  owner: Address;
  shares: bigint;
  lockupEnd: bigint;
  bump: number;
}

const stockCapDecoder = getStructDecoder([
  ["stock", bytes8Dec],
  ["cap", getU64Decoder()],
  ["exposure", getU64Decoder()],
]);

const poolDecoder = getStructDecoder([
  ["admin", getAddressDecoder()],
  ["settler", getAddressDecoder()],
  ["quoteSigner", getAddressDecoder()],
  ["usdcMint", getAddressDecoder()],
  ["vault", getAddressDecoder()],
  ["capital", getU64Decoder()],
  ["totalShares", getU64Decoder()],
  ["locked", getU64Decoder()],
  ["activeSeries", getU32Decoder()],
  ["lockupSecs", getI64Decoder()],
  ["claimWindowSecs", getI64Decoder()],
  ["caps", getArrayDecoder(stockCapDecoder, { size: 8 })],
  ["bump", getU8Decoder()],
  ["vaultBump", getU8Decoder()],
]);

const STATUSES: SeriesStatus[] = ["open", "frozen", "settled", "void"];

const seriesDecoder = getStructDecoder([
  ["pool", getAddressDecoder()],
  ["stock", bytes8Dec],
  ["freezeTs", getI64Decoder()],
  ["settleTs", getI64Decoder()],
  ["referenceClose", getU64Decoder()],
  ["settlementPrice", getU64Decoder()],
  ["status", getU8Decoder()],
  ["settledAt", getI64Decoder()],
  ["policies", getU32Decoder()],
  ["totalNotional", getU64Decoder()],
  ["totalPremium", getU64Decoder()],
  ["locked", getU64Decoder()],
  ["paid", getU64Decoder()],
  ["bump", getU8Decoder()],
]);

const policyDecoder = getStructDecoder([
  ["pool", getAddressDecoder()],
  ["series", getAddressDecoder()],
  ["buyer", getAddressDecoder()],
  ["nonce", getU64Decoder()],
  ["notional", getU64Decoder()],
  ["strikeBps", getU16Decoder()],
  ["widthBps", getU16Decoder()],
  ["premium", getU64Decoder()],
  ["maxPayout", getU64Decoder()],
  ["claimed", getBooleanDecoder()],
  ["payout", getU64Decoder()],
  ["boughtAt", getI64Decoder()],
  ["bump", getU8Decoder()],
]);

const positionDecoder = getStructDecoder([
  ["pool", getAddressDecoder()],
  ["owner", getAddressDecoder()],
  ["shares", getU64Decoder()],
  ["lockupEnd", getI64Decoder()],
  ["bump", getU8Decoder()],
]);

function body(name: AccountName, data: ReadonlyUint8Array): ReadonlyUint8Array {
  const d = accountDiscriminator(name);
  for (let i = 0; i < 8; i++) {
    if (data[i] !== d[i]) throw new Error(`account is not a gap_cover ${name}`);
  }
  return data.slice(8);
}

export function decodePool(data: ReadonlyUint8Array): Pool {
  const raw = poolDecoder.decode(body("Pool", data));
  return {
    ...raw,
    caps: raw.caps
      .filter((c) => c.stock.some((b) => b !== 0))
      .map((c) => ({ stock: decodeStock(c.stock), cap: c.cap, exposure: c.exposure })),
  };
}

export function decodeSeries(data: ReadonlyUint8Array): Series {
  const raw = seriesDecoder.decode(body("Series", data));
  const status = STATUSES[raw.status];
  if (!status) throw new Error(`unknown series status ${raw.status}`);
  return { ...raw, stock: decodeStock(raw.stock), status };
}

export function decodePolicy(data: ReadonlyUint8Array): Policy {
  return policyDecoder.decode(body("Policy", data));
}

export function decodePosition(data: ReadonlyUint8Array): UnderwriterPosition {
  return positionDecoder.decode(body("UnderwriterPosition", data));
}
