import logos from "@/data/token-logos.json";

/**
 * Logo lookup over src/data/token-logos.json, built from CoinGecko by `pnpm logos`
 * (scripts/token-logos.mjs): RWA images for stocks and ETFs, coin images for tokens, onchain token
 * images where CoinGecko lists a mint only onchain. Unknown symbols return null and render a
 * monogram.
 */
export interface LogoEntry {
  name: string;
  image: string | null;
  source: string;
}

type Map = Record<string, LogoEntry>;
const ASSETS = logos.assets as Map;
const TOKENS = logos.tokens as Map;
const PROTOCOLS = logos.protocols as Map;

export const LOGOS_AT = logos.generatedAt;

/** Stock or ETF (desk asset ticker such as NVDA): the CoinGecko RWA image. */
export function assetLogo(asset: string): LogoEntry | null {
  return ASSETS[asset.toUpperCase()] ?? null;
}

/** Token symbol as a lending market shows it (TSLAx, USDC, cbBTC, JupUSD). */
export function tokenLogo(symbol: string): LogoEntry | null {
  const s = symbol.toUpperCase();
  return TOKENS[s] ?? ASSETS[s] ?? (s.endsWith("X") ? (ASSETS[s.slice(0, -1)] ?? null) : null);
}

export function protocolLogo(protocol: "kamino" | "jupiter"): LogoEntry | null {
  return PROTOCOLS[protocol] ?? null;
}

export const PROTOCOL_NAME = { kamino: "Kamino", jupiter: "Jupiter Lend" } as const;

/** Every stock and ETF the desk tracks, for search. */
export const ASSET_LIST = Object.entries(ASSETS).map(([asset, e]) => ({ asset, name: e.name }));
