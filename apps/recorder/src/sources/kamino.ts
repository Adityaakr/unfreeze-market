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
  };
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
