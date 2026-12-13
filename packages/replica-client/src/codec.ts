// Borsh layouts of the replica_lending accounts and instruction arguments, written against
// programs/replica-lending/idl/replica_lending.json (test/codec.test.ts checks them).
import {
  fixDecoderSize,
  getAddressDecoder,
  getAddressEncoder,
  getArrayDecoder,
  getBooleanDecoder,
  getBytesDecoder,
  getI64Decoder,
  getI64Encoder,
  getStructDecoder,
  getU16Decoder,
  getU16Encoder,
  getU64Decoder,
  getU64Encoder,
  getU8Decoder,
  type Address,
  type ReadonlyUint8Array,
} from "@solana/kit";

import idl from "./idl/replica_lending.json" with { type: "json" };
import { MAX_RESERVES } from "./constants";

export type InstructionName =
  | "init_market"
  | "set_market"
  | "add_reserve"
  | "set_reserve"
  | "post_price"
  | "init_obligation"
  | "deposit"
  | "withdraw"
  | "borrow"
  | "repay"
  | "repay_with_collateral"
  | "liquidate";
export type AccountName = "Market" | "PriceFeed" | "Obligation";

function disc(list: { name: string; discriminator: number[] }[], name: string): Uint8Array {
  const found = list.find((x) => x.name === name);
  if (!found) throw new Error(`replica_lending IDL has no ${name}`);
  return Uint8Array.from(found.discriminator);
}

export const instructionDiscriminator = (name: InstructionName): Uint8Array =>
  disc(idl.instructions, name);
export const accountDiscriminator = (name: AccountName): Uint8Array => disc(idl.accounts, name);

// -- symbols -------------------------------------------------------------------

/** "TSLAx" -> 8 bytes, ASCII, zero padded. */
export function encodeSymbol(symbol: string): Uint8Array {
  const t = symbol.trim();
  if (!/^[A-Za-z0-9.]{1,8}$/.test(t)) throw new Error(`bad symbol ${symbol}`);
  const out = new Uint8Array(8);
  out.set(new TextEncoder().encode(t));
  return out;
}

export function decodeSymbol(b: ReadonlyUint8Array): string {
  let end = b.indexOf(0);
  if (end < 0) end = b.length;
  return new TextDecoder().decode(b.slice(0, end));
}

// -- args ------------------------------------------------------------------------

export type Protocol = "kamino" | "jupiter";
export const PROTOCOLS: Protocol[] = ["kamino", "jupiter"];

export interface MarketParams {
  keeper: Address;
  closeFactorBps: number;
  borrowRateBps: number;
  swapFeeBps: number;
  maxPriceAgeSecs: bigint;
}

export interface ReserveParams {
  ltvBps: number;
  liqThresholdBps: number;
  liqBonusBps: number;
}

const addrEnc = getAddressEncoder();
const u16Enc = getU16Encoder();
export const u64Encoder = getU64Encoder();
export const i64Encoder = getI64Encoder();

const cat = (...parts: ReadonlyUint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

export const encodeU8 = (v: number) => Uint8Array.of(v);
export const encodeBool = (v: boolean) => Uint8Array.of(v ? 1 : 0);
export const encodeU64 = (v: bigint) => Uint8Array.from(u64Encoder.encode(v));
export const encodeProtocol = (p: Protocol) => Uint8Array.of(PROTOCOLS.indexOf(p));

export function encodeMarketParams(p: MarketParams): Uint8Array {
  return cat(
    addrEnc.encode(p.keeper),
    u16Enc.encode(p.closeFactorBps),
    u16Enc.encode(p.borrowRateBps),
    u16Enc.encode(p.swapFeeBps),
    i64Encoder.encode(p.maxPriceAgeSecs),
  );
}

export function encodeReserveParams(p: ReserveParams): Uint8Array {
  return cat(
    u16Enc.encode(p.ltvBps),
    u16Enc.encode(p.liqThresholdBps),
    u16Enc.encode(p.liqBonusBps),
  );
}

// -- accounts ----------------------------------------------------------------------

export interface Reserve {
  mint: Address;
  feed: Address;
  vault: Address;
  tokenProgram: Address;
  symbol: string;
  decimals: number;
  ltvBps: number;
  liqThresholdBps: number;
  liqBonusBps: number;
  deposited: bigint;
}

export interface Market {
  admin: Address;
  keeper: Address;
  id: number;
  protocol: Protocol;
  quoteMint: Address;
  quoteDecimals: number;
  liquidityVault: Address;
  quoteTokenProgram: Address;
  closeFactorBps: number;
  borrowRateBps: number;
  swapFeeBps: number;
  maxPriceAgeSecs: bigint;
  totalDebt: bigint;
  /** Listed reserves with their slot; empty slots are left out. */
  reserves: (Reserve & { slot: number })[];
  bump: number;
}

export interface PriceFeed {
  market: Address;
  mint: Address;
  /** USD per protocol unit x 1e8. */
  price: bigint;
  publishTs: bigint;
  lastChangeTs: bigint;
  marketOpen: boolean;
  bump: number;
}

export interface Obligation {
  market: Address;
  owner: Address;
  seed: number;
  deposits: bigint[];
  debt: bigint;
  lastAccrualTs: bigint;
  bump: number;
}

const addr = getAddressDecoder();
const reserveDecoder = getStructDecoder([
  ["mint", addr],
  ["feed", addr],
  ["vault", addr],
  ["tokenProgram", addr],
  ["symbol", fixDecoderSize(getBytesDecoder(), 8)],
  ["decimals", getU8Decoder()],
  ["ltvBps", getU16Decoder()],
  ["liqThresholdBps", getU16Decoder()],
  ["liqBonusBps", getU16Decoder()],
  ["deposited", getU64Decoder()],
]);

const marketDecoder = getStructDecoder([
  ["admin", addr],
  ["keeper", addr],
  ["id", getU8Decoder()],
  ["protocol", getU8Decoder()],
  ["quoteMint", addr],
  ["quoteDecimals", getU8Decoder()],
  ["liquidityVault", addr],
  ["quoteTokenProgram", addr],
  ["closeFactorBps", getU16Decoder()],
  ["borrowRateBps", getU16Decoder()],
  ["swapFeeBps", getU16Decoder()],
  ["maxPriceAgeSecs", getI64Decoder()],
  ["totalDebt", getU64Decoder()],
  ["reserves", getArrayDecoder(reserveDecoder, { size: MAX_RESERVES })],
  ["bump", getU8Decoder()],
]);

const feedDecoder = getStructDecoder([
  ["market", addr],
  ["mint", addr],
  ["price", getU64Decoder()],
  ["publishTs", getI64Decoder()],
  ["lastChangeTs", getI64Decoder()],
  ["marketOpen", getBooleanDecoder()],
  ["bump", getU8Decoder()],
]);

const obligationDecoder = getStructDecoder([
  ["market", addr],
  ["owner", addr],
  ["seed", getU8Decoder()],
  ["deposits", getArrayDecoder(getU64Decoder(), { size: MAX_RESERVES })],
  ["debt", getU64Decoder()],
  ["lastAccrualTs", getI64Decoder()],
  ["bump", getU8Decoder()],
]);

const DEFAULT_ADDRESS = "11111111111111111111111111111111";

function body(data: ReadonlyUint8Array, name: AccountName): ReadonlyUint8Array {
  const d = accountDiscriminator(name);
  if (data.length < 8 || d.some((b, i) => data[i] !== b)) throw new Error(`not a ${name} account`);
  return data.slice(8);
}

export function decodeMarket(data: ReadonlyUint8Array): Market {
  const m = marketDecoder.decode(body(data, "Market"));
  return {
    ...m,
    protocol: PROTOCOLS[m.protocol] ?? "kamino",
    reserves: m.reserves
      .map((r, slot) => ({ ...r, slot, symbol: decodeSymbol(r.symbol) }))
      .filter((r) => r.mint !== DEFAULT_ADDRESS),
  };
}

export const decodePriceFeed = (data: ReadonlyUint8Array): PriceFeed =>
  feedDecoder.decode(body(data, "PriceFeed"));

export function decodeObligation(data: ReadonlyUint8Array): Obligation {
  const o = obligationDecoder.decode(body(data, "Obligation"));
  return { ...o, deposits: [...o.deposits] };
}

/** Byte offsets (including the 8-byte discriminator) for memcmp filters. */
export const OBLIGATION_OFFSET = { market: 8n, owner: 40n } as const;
