export type AssetKind = "stock" | "etf" | "treasury";

export interface AssetConfig {
  /** Ticker used everywhere in Unfreeze. */
  asset: string;
  /** CoinGecko RWA id. */
  rwaId: string;
  kind: AssetKind;
  /** CoinGecko /public_treasury entity and the coin it holds, for treasury companies. */
  treasuryEntity?: string;
  treasuryCoin?: string;
  /** Solana mints accepted as collateral that CoinGecko's RWA tokens list may not carry. */
  extraMints?: { mint: string; symbol: string; issuer: string }[];
}

/** Stocks used as collateral on Kamino (xStocks, Sentora xStocks, Opening Bell, STRCx) and Jupiter Lend. */
export const ASSETS: AssetConfig[] = [
  { asset: "NVDA", rwaId: "nvidia", kind: "stock" },
  { asset: "TSLA", rwaId: "tesla", kind: "stock" },
  { asset: "SPY", rwaId: "spdr-s-p-500-etf-trust", kind: "etf" },
  { asset: "QQQ", rwaId: "invesco-qqq-etf", kind: "etf" },
  { asset: "AAPL", rwaId: "apple", kind: "stock" },
  { asset: "GOOGL", rwaId: "alphabet-class-a", kind: "stock" },
  { asset: "META", rwaId: "meta-platforms", kind: "stock" },
  { asset: "HOOD", rwaId: "robinhood-markets", kind: "stock" },
  { asset: "CRCL", rwaId: "circle-internet-group", kind: "stock" },
  { asset: "MSTR", rwaId: "microstrategy", kind: "treasury", treasuryEntity: "strategy", treasuryCoin: "bitcoin" },
  {
    asset: "FWDI",
    rwaId: "forward-industries",
    kind: "treasury",
    treasuryEntity: "forward-industries",
    treasuryCoin: "solana",
    extraMints: [{ mint: "7GzQgf6DPo6ZANjnbhe9tNCpkGTv3zqHbsDx74jyQf9", symbol: "FWDI", issuer: "superstate" }],
  },
  {
    asset: "GLXY",
    rwaId: "galaxy-digital",
    kind: "treasury",
    treasuryEntity: "galaxy-digital-holdings-ltd",
    treasuryCoin: "bitcoin",
    extraMints: [{ mint: "2HehXG149TXuVptQhbiWAWDjbbuCsXSAtLTB5wc2aajK", symbol: "GLXY", issuer: "superstate" }],
  },
  { asset: "STRC", rwaId: "strategy-pp-variable", kind: "stock" },
];

export const KAMINO_PROGRAM = "KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD";

/** Kamino markets that hold stock collateral. */
export const KAMINO_MARKETS: { market: string; name: string }[] = [
  { market: "5wJeMrUYECGq41fxRESKALVcHnNX26TAWy4W98yULsua", name: "xStocks" },
  { market: "8BNUWRSibVasaAmhYpBCFpGgMisGKfVAf9ho3Cmf6vjr", name: "Sentora xStocks" },
  { market: "CF32kn7AY8X1bW7ZkGcHc4X9ZWTxqKGCJk6QwrQkDcdw", name: "Superstate Opening Bell" },
  { market: "B7a2Dmdnfg8zfZX2814d6Xo6ctxs22jnTuCcjTq5KcPD", name: "STRCx" },
];

export const TREASURY_COINS = ["bitcoin", "solana", "ethereum"];

export interface RecorderEnv {
  coingeckoKey: string;
  databaseUrl: string;
  rpcUrl: string;
  port: number;
  /** Minutes between ticks outside the weekend freeze window. */
  offHoursEveryMin: number;
  loansEveryMin: number;
  jupLoansEveryMin: number;
  /** Below this many remaining monthly credits, always run at the off-hours cadence. */
  creditFloor: number;
  enableWs: boolean;
  /** Pools at or above this reserve get a WebSocket trade subscription. */
  wsMinReserveUsd: number;
  /** Pools at or above this reserve are polled every tick. */
  poolMinReserveUsd: number;
  /** WebSocket messages per UTC day before the stream pauses (0.1 credit each). */
  wsDailyMsgCap: number;
  ratePerMinute: number;
}

export function readEnv(env: Record<string, string | undefined> = process.env): RecorderEnv {
  const need = (k: string): string => {
    const v = env[k];
    if (!v) throw new Error(`${k} is not set`);
    return v;
  };
  return {
    coingeckoKey: need("COINGECKO_API_KEY"),
    databaseUrl: need("DATABASE_URL"),
    rpcUrl: env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com",
    port: Number(env.PORT || 8080),
    offHoursEveryMin: Number(env.OFF_HOURS_EVERY_MIN || 5),
    loansEveryMin: Number(env.LOANS_EVERY_MIN || 10),
    jupLoansEveryMin: Number(env.JUP_LOANS_EVERY_MIN || 30),
    creditFloor: Number(env.CREDIT_FLOOR || 60000),
    enableWs: env.ENABLE_WS !== "0",
    wsMinReserveUsd: Number(env.WS_MIN_RESERVE_USD || 250_000),
    poolMinReserveUsd: Number(env.POOL_MIN_RESERVE_USD || 25_000),
    wsDailyMsgCap: Number(env.WS_DAILY_MSG_CAP || 100_000),
    ratePerMinute: Number(env.CG_RATE_PER_MIN || 300),
  };
}
