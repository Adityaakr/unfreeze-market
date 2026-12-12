export type QuoteSource = "pool" | "ticker" | "perp" | "token_price" | "treasury" | "coin" | "rwa_aggregate";

export interface QuoteRow {
  asset: string;
  source: QuoteSource;
  venue: string;
  instrument: string;
  coinId: string | null;
  priceUsd: number | null;
  multiplier: number | null;
  weightBasis: string | null;
  weightUsd: number | null;
  volume24hUsd: number | null;
  observedAt: Date | null;
  stale: boolean;
  anomaly: boolean;
  extra: Record<string, unknown> | null;
}

export interface OracleRow {
  protocol: "kamino" | "jupiter";
  market: string;
  account: string;
  asset: string | null;
  mint: string;
  symbol: string;
  price: string | null;
  oracleUpdatedAt: Date | null;
  slot: number | null;
  extra: Record<string, unknown>;
}

export interface LoanRow {
  protocol: "kamino" | "jupiter";
  market: string;
  account: string;
  owner: string | null;
  collateral: unknown[];
  debt: unknown[];
  depositedValueUsd: string | null;
  debtValueUsd: string | null;
  bfAdjustedDebtUsd: string | null;
  allowedBorrowUsd: string | null;
  liquidationBorrowUsd: string | null;
  lastUpdateSlot: number | null;
  extra: Record<string, unknown> | null;
}

export interface SolanaToken {
  mint: string;
  symbol: string;
  coinId: string | null;
  issuer: string | null;
}

export interface PoolRef {
  pool: string;
  name: string;
  dex: string | null;
  mint: string;
  reserveUsd: number | null;
}

export interface AssetState {
  asset: string;
  rwaId: string;
  name: string | null;
  kind: string;
  treasuryEntity: string | null;
  treasuryCoin: string | null;
  solanaTokens: SolanaToken[];
  pools: PoolRef[];
  /** coin_id -> mint for xStocks wrappers (same multiplier on every chain). */
  coinIdToMint: Record<string, string>;
}
