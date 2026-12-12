export interface JupToken {
  address: string;
  symbol: string;
  decimals: number;
  price: string;
  coingeckoId?: string | null;
  scaledUiConfig?: { multiplier: number; newMultiplier?: number; newMultiplierEffectiveTimestamp?: string } | null;
}

export interface JupVault {
  id: number;
  address: string;
  supplyToken: JupToken;
  borrowToken: JupToken;
  oracle: string;
  oraclePrice: string;
  oraclePriceOperate?: string;
  oraclePriceLiquidate?: string;
  oracleSources?: unknown;
  /** Unix milliseconds. */
  oracleTimestamp: number | null;
  collateralFactor: string;
  liquidationThreshold: string;
  liquidationMaxLimit?: string;
  liquidationPenalty: string;
  totalPositions: number;
  totalBorrow: string;
  totalSupply: string;
  [k: string]: unknown;
}

const JUP_LEND = process.env.JUP_LEND_API || "https://lite-api.jup.ag/lend/v1";

export async function fetchJupVaults(): Promise<JupVault[]> {
  const res = await fetch(`${JUP_LEND}/borrow/vaults`);
  if (!res.ok) throw new Error(`jupiter vaults ${res.status}`);
  return (await res.json()) as JupVault[];
}

/**
 * Jupiter Lend oracle prices are fixed point with 15 decimals (collateral in debt-token units).
 * Checked 2026-12-12: NVDAx 128503071709114304 -> 128.50 against a token price of 127.87.
 */
export function jupOraclePrice(v: JupVault, field: "oraclePrice" | "oraclePriceOperate" | "oraclePriceLiquidate" = "oraclePrice"): string | null {
  const raw = v[field];
  if (typeof raw !== "string" || !/^\d+$/.test(raw)) return null;
  const s = raw.padStart(16, "0");
  return `${s.slice(0, -15)}.${s.slice(-15)}`.replace(/0+$/, "").replace(/\.$/, "");
}
