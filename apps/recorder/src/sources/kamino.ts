import Decimal from "decimal.js";
import { KAMINO_PROGRAM, KAMINO_MARKETS } from "../config";
import { readPubkey, readU128, sfToString, type SolanaRpc } from "../rpc";

export interface KaminoReserveMeta {
  market: string;
  marketName: string;
  reserve: string;
  symbol: string;
  mint: string;
  maxLtv: string;
}

/** Reserve list from the Kamino API (cached by the caller). */
export async function fetchKaminoReserves(): Promise<KaminoReserveMeta[]> {
  const out: KaminoReserveMeta[] = [];
  for (const m of KAMINO_MARKETS) {
    const res = await fetch(`https://api.kamino.finance/kamino-market/${m.market}/reserves/metrics?env=mainnet-beta`);
    if (!res.ok) throw new Error(`kamino reserves ${m.name}: ${res.status}`);
    const rows = (await res.json()) as { reserve: string; liquidityToken: string; liquidityTokenMint: string; maxLtv: string }[];
    for (const r of rows) {
      out.push({ market: m.market, marketName: m.name, reserve: r.reserve, symbol: r.liquidityToken, mint: r.liquidityTokenMint, maxLtv: r.maxLtv });
    }
  }
  return out;
}

/** Fields of a klend Reserve account that say which price the market is using. */
export interface DecodedReserve {
  lastUpdateSlot: bigint;
  stale: boolean;
  priceStatus: number;
  lendingMarket: string;
  mint: string;
  availableAmount: bigint;
  borrowedAmount: string;
  marketPrice: string;
  marketPriceUpdatedTs: number;
  mintDecimals: number;
  /** Scope OraclePrices account the reserve prices from (config.tokenInfo.scopeConfiguration). */
  scopeFeed: string;
  /** Scope price chain: indices multiplied together; 65535 ends the chain. */
  scopeChain: number[];
}

// Offsets in the klend Reserve account (verified against the Kamino API price on 2026-12-12).
export function decodeReserve(buf: Buffer): DecodedReserve {
  return {
    lastUpdateSlot: buf.readBigUInt64LE(16),
    stale: buf[24] === 1,
    priceStatus: buf[25] ?? 0,
    lendingMarket: readPubkey(buf, 32),
    mint: readPubkey(buf, 128),
    availableAmount: buf.readBigUInt64LE(224),
    borrowedAmount: sfToString(readU128(buf, 232)),
    marketPrice: sfToString(readU128(buf, 248)),
    marketPriceUpdatedTs: Number(buf.readBigUInt64LE(264)),
    mintDecimals: Number(buf.readBigUInt64LE(272)),
    scopeFeed: readPubkey(buf, SCOPE_CONFIG_AT),
    scopeChain: [0, 1, 2, 3].map((i) => buf.readUInt16LE(SCOPE_CONFIG_AT + 32 + 2 * i)).filter((i) => i !== SCOPE_CHAIN_END),
  };
}

// ---- Scope ----
// The reserve's cached market price (offset 248) only moves when a transaction refreshes the
// reserve, so an idle reserve keeps an old price for months (Opening Bell GLXY: $21.05 from 8 Oct
// 2026 while the Scope feed said $9.325). Liquidations refresh from Scope first, so Scope is the
// price that counts. Offsets checked against klend-sdk getOracleMarketPrice on 2026-12-13.
const SCOPE_CONFIG_AT = 5112;
const SCOPE_CHAIN_END = 65535;
const SCOPE_PRICES_AT = 40; // 8-byte discriminator + oracle_mappings pubkey
const SCOPE_DATED_PRICE_LEN = 56; // value u64, exp u64, last_updated_slot u64, unix_timestamp u64, generic [u8; 24]
export const SCOPE_PRICES_LEN = SCOPE_PRICES_AT + 512 * SCOPE_DATED_PRICE_LEN;

export interface ScopePrice {
  price: string;
  /** Oldest unix_timestamp along the chain (crank time, not the time the price last changed). */
  updatedTs: number;
}

/** Price of one Scope chain from an OraclePrices account, or null if the chain is empty or unset. */
export function scopeChainPrice(prices: Buffer, chain: number[]): ScopePrice | null {
  if (chain.length === 0 || prices.length < SCOPE_PRICES_LEN) return null;
  let price = new Decimal(1);
  let ts = Number.MAX_SAFE_INTEGER;
  for (const i of chain) {
    if (i >= 512) return null;
    const o = SCOPE_PRICES_AT + i * SCOPE_DATED_PRICE_LEN;
    const value = prices.readBigUInt64LE(o);
    const exp = Number(prices.readBigUInt64LE(o + 8));
    const t = Number(prices.readBigUInt64LE(o + 24));
    if (value === 0n || t === 0) return null;
    price = price.mul(new Decimal(value.toString()).div(new Decimal(10).pow(exp)));
    ts = Math.min(ts, t);
  }
  return { price: price.toString(), updatedTs: ts };
}

// ---- Obligations ----
const OBLIGATION_SIZE = 3344;
const DEPOSITS_AT = 96;
const DEPOSIT_LEN = 136;
const DEPOSITS_N = 8;
const BORROWS_AT = 1208;
const BORROW_LEN = 200;
const BORROWS_N = 5;
const DEFAULT_PUBKEY = "11111111111111111111111111111111";

export interface DecodedObligation {
  obligation: string;
  lastUpdateSlot: bigint;
  market: string;
  owner: string;
  deposits: { reserve: string; depositedAmount: string; marketValueUsd: string }[];
  borrows: { reserve: string; borrowedAmount: string; marketValueUsd: string; bfAdjustedValueUsd: string }[];
  depositedValueUsd: string;
  bfAdjustedDebtUsd: string;
  borrowedAssetsValueUsd: string;
  allowedBorrowUsd: string;
  unhealthyBorrowUsd: string;
}

export function decodeObligation(pubkey: string, buf: Buffer): DecodedObligation {
  const deposits: DecodedObligation["deposits"] = [];
  for (let i = 0; i < DEPOSITS_N; i++) {
    const o = DEPOSITS_AT + i * DEPOSIT_LEN;
    const reserve = readPubkey(buf, o);
    if (reserve === DEFAULT_PUBKEY) continue;
    const amount = buf.readBigUInt64LE(o + 32);
    if (amount === 0n) continue;
    deposits.push({ reserve, depositedAmount: amount.toString(), marketValueUsd: sfToString(readU128(buf, o + 40)) });
  }
  const borrows: DecodedObligation["borrows"] = [];
  for (let i = 0; i < BORROWS_N; i++) {
    const o = BORROWS_AT + i * BORROW_LEN;
    const reserve = readPubkey(buf, o);
    if (reserve === DEFAULT_PUBKEY) continue;
    // borrow_reserve 32, cumulative_borrow_rate_bsf 48, last_borrowed_at 8
    const borrowed = readU128(buf, o + 88);
    if (borrowed === 0n) continue;
    borrows.push({
      reserve,
      borrowedAmount: sfToString(borrowed),
      marketValueUsd: sfToString(readU128(buf, o + 104)),
      bfAdjustedValueUsd: sfToString(readU128(buf, o + 120)),
    });
  }
  return {
    obligation: pubkey,
    lastUpdateSlot: buf.readBigUInt64LE(16),
    market: readPubkey(buf, 32),
    owner: readPubkey(buf, 64),
    deposits,
    borrows,
    depositedValueUsd: sfToString(readU128(buf, 1192)),
    bfAdjustedDebtUsd: sfToString(readU128(buf, 2208)),
    borrowedAssetsValueUsd: sfToString(readU128(buf, 2224)),
    allowedBorrowUsd: sfToString(readU128(buf, 2240)),
    unhealthyBorrowUsd: sfToString(readU128(buf, 2256)),
  };
}

export async function fetchObligations(rpc: SolanaRpc, market: string): Promise<DecodedObligation[]> {
  const accounts = await rpc.getProgramAccounts(
    KAMINO_PROGRAM,
    [{ dataSize: OBLIGATION_SIZE }, { memcmp: { offset: 32, bytes: market } }],
    { offset: 0, length: 2272 },
  );
  return accounts.map((a) => decodeObligation(a.pubkey, a.data));
}
