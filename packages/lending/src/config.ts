// Static addresses and the market universe Unfreeze watches.

export const KAMINO_PROGRAM_ID = "KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD";
export const KAMINO_API = "https://api.kamino.finance";
export const JUPITER_API = "https://api.jup.ag";
export const JUPITER_LITE_API = "https://lite-api.jup.ag";
export const DEFAULT_RPC_URL = "https://api.mainnet-beta.solana.com";

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export type MarketKind = "xstocks" | "opening-bell" | "single-stock";

export interface KaminoMarketRef {
  protocol: "kamino";
  address: string;
  name: string;
  kind: MarketKind;
  /** Market address lookup table (from the Kamino API). */
  lookupTable: string;
}

/** Kamino lending markets with tokenized-stock collateral (found via GET /v2/kamino-market, Dec 2026). */
export const KAMINO_STOCK_MARKETS: KaminoMarketRef[] = [
  {
    protocol: "kamino",
    address: "5wJeMrUYECGq41fxRESKALVcHnNX26TAWy4W98yULsua",
    name: "xStocks Market",
    kind: "xstocks",
    lookupTable: "8ofreL6hKfEet1DnhHVGvCTnSdz4pg85PpbuCUHnEcKm",
  },
  {
    protocol: "kamino",
    address: "8BNUWRSibVasaAmhYpBCFpGgMisGKfVAf9ho3Cmf6vjr",
    name: "Sentora xStocks Market",
    kind: "xstocks",
    lookupTable: "4kWGZx51U4RqnjtBVaLVmENnuhMi5cDddxV5MEAsmJ3o",
  },
  {
    protocol: "kamino",
    address: "CF32kn7AY8X1bW7ZkGcHc4X9ZWTxqKGCJk6QwrQkDcdw",
    name: "Superstate Opening Bell Market",
    kind: "opening-bell",
    lookupTable: "EDGGH4ZrHDgX44F7ZmipZ2SdGKiJR7Jc8jm2ZfvHj8MD",
  },
  {
    protocol: "kamino",
    address: "B7a2Dmdnfg8zfZX2814d6Xo6ctxs22jnTuCcjTq5KcPD",
    name: "STRCx Market",
    kind: "single-stock",
    lookupTable: "364yzKPF3mRWfAjgur9f9i2RWECzRq1Fyye14PEttRsx",
  },
];

/** Jupiter Lend vault ids whose collateral is an xStock (found via GET /lend/v1/borrow/vaults, Dec 2026). */
export const JUPITER_STOCK_VAULT_IDS = [77, 78, 79, 80, 81, 82, 83, 84] as const;

/**
 * Tokenized-stock mints that may back loans. xStocks mints start with "Xs"; Opening Bell lists
 * Superstate tokens by symbol. USTB/USCC are fund tokens, not equities, and are excluded.
 */
export const OPENING_BELL_STOCK_SYMBOLS = new Set(["FWDI", "GLXY"]);

export function isStockMint(mint: string, symbol?: string): boolean {
  if (mint.startsWith("Xs")) return true;
  return symbol !== undefined && OPENING_BELL_STOCK_SYMBOLS.has(symbol);
}
