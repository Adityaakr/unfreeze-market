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
  /** Cumulative borrow rate (scaled by 2^60) as of the reserve's last update. */
  cumulativeBorrowRateSf: bigint;
  /** Liquidity tokens (raw units) behind one collateral (cToken) unit. */
  liquidityPerCtoken: string;
  loanToValuePct: number;
  liquidationThresholdPct: number;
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
    cumulativeBorrowRateSf: readU128(buf, 296),
    liquidityPerCtoken: liquidityPerCtoken(buf),
    loanToValuePct: buf[4872] ?? 0,
    liquidationThresholdPct: buf[4873] ?? 0,
    scopeChain: [0, 1, 2, 3].map((i) => buf.readUInt16LE(SCOPE_CONFIG_AT + 32 + 2 * i)).filter((i) => i !== SCOPE_CHAIN_END),
  };
}

// Reserve offsets beyond the price (checked against klend-sdk on 2026-12-13 for 22 reserves):
// cumulative_borrow_rate_bsf 296, accumulated protocol / referrer / pending referrer fees (sf) 344,
// 360, 376, collateral mint_total_supply 2592, config loan_to_value_pct 4872, liquidation_threshold_pct 4873.
function liquidityPerCtoken(buf: Buffer): string {
  if (buf.length < 2600) return "1";
  const SCALE = new Decimal(2).pow(60);
  const borrowedSf = readU128(buf, 232);
  const feesSf = readU128(buf, 344) + readU128(buf, 360) + readU128(buf, 376);
  const total = new Decimal(buf.readBigUInt64LE(224).toString()).add(
    new Decimal((borrowedSf - feesSf).toString()).div(SCALE),
  );
  const supply = new Decimal(buf.readBigUInt64LE(2592).toString());
  return supply.gt(0) && total.gt(0) ? total.div(supply).toString() : "1";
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
  borrows: { reserve: string; borrowedAmount: string; marketValueUsd: string; bfAdjustedValueUsd: string; cumulativeBorrowRateSf: bigint }[];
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
      cumulativeBorrowRateSf: readU128(buf, o + 32),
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

// ---- Loan value at today's prices ----
/**
 * Every reserve's current price (Scope, else the reserve cache), cToken rate, borrow index and
 * limits, to revalue obligations whose stored values date from their last refresh.
 */
export async function fetchReservePricing(rpc: SolanaRpc, addresses: string[], errors: string[]): Promise<Map<string, ReservePricing>> {
  const out = new Map<string, ReservePricing>();
  const decoded = new Map<string, ReturnType<typeof decodeReserve>>();
  for (let i = 0; i < addresses.length; i += 100) {
    const chunk = addresses.slice(i, i + 100);
    const { accounts } = await rpc.getMultipleAccounts(chunk);
    chunk.forEach((a, j) => { const b = accounts[j]; if (b) decoded.set(a, decodeReserve(b)); });
  }
  const feeds = [...new Set([...decoded.values()].flatMap((d) => (d.scopeChain.length ? [d.scopeFeed] : [])))];
  const scope = new Map<string, Buffer>();
  if (feeds.length) {
    try {
      const r = await rpc.getMultipleAccounts(feeds);
      feeds.forEach((f, i) => { const b = r.accounts[i]; if (b) scope.set(f, b); });
    } catch (e) {
      errors.push(`kamino loan scope: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  for (const [a, d] of decoded) {
    const sbuf = scope.get(d.scopeFeed);
    const sp = sbuf ? scopeChainPrice(sbuf, d.scopeChain) : null;
    out.set(a, {
      price: new Decimal(sp?.price ?? d.marketPrice), decimals: d.mintDecimals, liquidityPerCtoken: new Decimal(d.liquidityPerCtoken),
      cumulativeBorrowRateSf: d.cumulativeBorrowRateSf, loanToValuePct: d.loanToValuePct, liquidationThresholdPct: d.liquidationThresholdPct,
    });
  }
  return out;
}

/** What one reserve needs to value obligation legs now. */
export interface ReservePricing {
  /** USD per whole token: the Scope price (falls back to the reserve's cached price). */
  price: Decimal;
  decimals: number;
  liquidityPerCtoken: Decimal;
  cumulativeBorrowRateSf: bigint;
  loanToValuePct: number;
  liquidationThresholdPct: number;
}

export interface RepricedLoan {
  deposits: string[];
  borrows: { marketValueUsd: string; bfAdjustedValueUsd: string }[];
  depositedValueUsd: string;
  debtValueUsd: string;
  bfAdjustedDebtUsd: string;
  allowedBorrowUsd: string;
  liquidationBorrowUsd: string;
}

/**
 * An obligation's stored values are as of its last refresh, which can be days old: Opening Bell's
 * largest loan still showed $3.50M debt and $11.49M collateral from 3 Dec 2026 while Kamino's API
 * said $2.50M and $8.28M. Revalue every leg from its amounts: collateral = cTokens x liquidity per
 * cToken x price, debt = borrowed amount x reserve rate / obligation rate (interest since the last
 * update) x price. Borrow limits and borrow-factor debt keep their stored ratio to the collateral
 * and debt (so elevation-group parameters carry over); without stored values, the reserve LTV and
 * liquidation threshold apply. Returns null when a reserve is missing.
 */
export function repriceObligation(o: DecodedObligation, reserves: Map<string, ReservePricing>): RepricedLoan | null {
  const ten = (d: number) => new Decimal(10).pow(d);
  const deposits: Decimal[] = [];
  let allowedFromConfig = new Decimal(0);
  let liquidationFromConfig = new Decimal(0);
  for (const d of o.deposits) {
    const r = reserves.get(d.reserve);
    if (!r) return null;
    const v = new Decimal(d.depositedAmount).mul(r.liquidityPerCtoken).div(ten(r.decimals)).mul(r.price);
    deposits.push(v);
    allowedFromConfig = allowedFromConfig.add(v.mul(r.loanToValuePct).div(100));
    liquidationFromConfig = liquidationFromConfig.add(v.mul(r.liquidationThresholdPct).div(100));
  }
  const borrows: RepricedLoan["borrows"] = [];
  let debt = new Decimal(0);
  let bfDebt = new Decimal(0);
  for (const b of o.borrows) {
    const r = reserves.get(b.reserve);
    if (!r) return null;
    const accrual =
      b.cumulativeBorrowRateSf > 0n && r.cumulativeBorrowRateSf >= b.cumulativeBorrowRateSf
        ? new Decimal(r.cumulativeBorrowRateSf.toString()).div(b.cumulativeBorrowRateSf.toString())
        : new Decimal(1);
    const v = new Decimal(b.borrowedAmount).mul(accrual).div(ten(r.decimals)).mul(r.price);
    const storedMv = new Decimal(b.marketValueUsd);
    const bfRatio = storedMv.gt(0) ? new Decimal(b.bfAdjustedValueUsd).div(storedMv) : new Decimal(1);
    borrows.push({ marketValueUsd: v.toString(), bfAdjustedValueUsd: v.mul(bfRatio).toString() });
    debt = debt.add(v);
    bfDebt = bfDebt.add(v.mul(bfRatio));
  }
  const deposited = deposits.reduce((a, b) => a.add(b), new Decimal(0));
  const storedDeposited = new Decimal(o.depositedValueUsd);
  const scale = storedDeposited.gt(0) ? deposited.div(storedDeposited) : null;
  return {
    deposits: deposits.map((d) => d.toString()),
    borrows,
    depositedValueUsd: deposited.toString(),
    debtValueUsd: debt.toString(),
    bfAdjustedDebtUsd: bfDebt.toString(),
    allowedBorrowUsd: (scale ? new Decimal(o.allowedBorrowUsd).mul(scale) : allowedFromConfig).toString(),
    liquidationBorrowUsd: (scale ? new Decimal(o.unhealthyBorrowUsd).mul(scale) : liquidationFromConfig).toString(),
  };
}
