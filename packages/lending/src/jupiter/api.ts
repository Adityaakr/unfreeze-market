// Jupiter Lend public REST API (no key needed for reads at the time of writing).
import { JUPITER_API } from "../config.js";
import { fetchJson } from "../rpc.js";

export interface JupToken {
  address: string;
  symbol: string;
  name: string;
  decimals: number;
  price: string;
  coingeckoId?: string;
  updatedAt?: string;
  scaledUiConfig?: {
    multiplier: number;
    newMultiplier: number;
    newMultiplierEffectiveTimestamp: string;
  };
}

export interface JupVault {
  id: number;
  address: string;
  type: number;
  supplyToken: JupToken;
  borrowToken: JupToken;
  /** Token units (supply token decimals). */
  totalSupply: string;
  /** Token units (borrow token decimals). */
  totalBorrow: string;
  /** Per mille: 650 = 65%. */
  collateralFactor: string;
  liquidationThreshold: string;
  liquidationMaxLimit: string;
  liquidationPenalty: string;
  totalPositions: number;
  oracle: string;
  /** Borrow token per supply token, scaled by 1e15 (both legs normalised to 9 decimals). */
  oraclePrice: string;
  oraclePriceOperate: string;
  oraclePriceLiquidate: string;
  oracleSources: Array<{
    source: string;
    invert: boolean;
    multiplier: string;
    divisor: string;
    sourceType: Record<string, unknown>;
    suspended?: boolean;
  }>;
  /** Milliseconds; this is the API's read time, not the feed's publish time. */
  oracleTimestamp: number;
  borrowable: string;
  minimumBorrowing: string;
}

export interface JupApiPosition {
  id: number;
  vaultId: number;
  address: string;
  /** Collateral in supply-token units. */
  supply: string;
  /** Debt in borrow-token units. */
  borrow: string;
  dustBorrow: string;
  isLiquidated: boolean;
  isSupplyPosition: boolean;
  tick: number;
  tickId: number;
  ownerAddress: string;
  vault: JupVault;
}

export const JUP_ORACLE_PRICE_SCALE = 15;

function headers(): HeadersInit {
  const key = process.env.JUPITER_API_KEY;
  return key ? { "x-api-key": key } : {};
}

export function getJupiterVaults(): Promise<JupVault[]> {
  return fetchJson<JupVault[]>(`${JUPITER_API}/lend/v1/borrow/vaults`, { headers: headers() });
}

/** A wallet's Jupiter Lend borrow positions (every vault). */
export function getJupiterWalletPositions(wallet: string): Promise<JupApiPosition[]> {
  return fetchJson<JupApiPosition[]>(
    `${JUPITER_API}/lend/v1/borrow/positions?users=${encodeURIComponent(wallet)}`,
    { headers: headers() },
  );
}
