/** Read models for the devnet replica (JSON-safe). */
import type { Clock } from "@/lib/desk/types";

export interface DevnetFeedView {
  symbol: string;
  asset: string;
  name: string;
  slot: number;
  mint: string;
  feed: string;
  /** Replica oracle, USD per share. */
  pricePerShare: number;
  multiplier: number;
  lastChange: string;
  lastPost: string;
  open: boolean;
  ltv: number;
  liquidationThreshold: number;
  bonus: number;
  /** The mainnet Kamino reserve or Jupiter vault the feed copies. */
  mainnetReserve: string;
  shadow: number | null;
  gap: number | null;
}

export interface DevnetMarketView {
  key: string;
  name: string;
  address: string;
  protocol: "kamino" | "jupiter";
  mirrors: string;
  closeFactor: number;
  borrowApr: number;
  totalDebtUsd: number;
  liquidityUsd: number | null;
  feeds: DevnetFeedView[];
}

export interface DevnetPositionView {
  label: string;
  owner: string;
  obligation: string;
  market: string;
  marketName: string;
  symbol: string;
  debtUsd: number;
  collateralUsd: number;
  health: number | null;
  healthAtSeed: number;
  mirrors: { protocol: string; account: string; debtUsd: number; scale: number };
}

export interface DevnetStatus {
  programId: string;
  keeper: string;
  usdcMint: string;
  clock: Clock;
  markets: DevnetMarketView[];
  positions: DevnetPositionView[];
  readAt: string;
}

export interface DevnetBuild {
  ok: boolean;
  error?: string;
  txBase64?: string;
  /** Relay ticket: /api/devnet/submit sends only transactions this server built. */
  ticket?: string;
  summary?: string;
  simulation?: { ok: boolean; message: string; unitsConsumed: number | null; logs: string[] };
  /** What the transaction does to the loan, at the replica oracle. */
  after?: { health: number | null; debtUsd: number; collateralShares: number };
}

export interface DevnetBalances {
  wallet: string;
  sol: number;
  usdc: number;
  shares: Record<string, number>;
}
