/**
 * The 13 stocks that back loans on Kamino and Jupiter Lend, with the CoinGecko ids behind each
 * (same universe as apps/recorder/src/config.ts). `mint` is the Solana collateral mint the lending
 * markets accept; mints and wrapper coin ids were read from /rwas/{id}?tokens=true (Dec 2026).
 * Safe on the client: no key, only public ids.
 */
export type AssetKind = "stock" | "etf" | "treasury";

export interface CgAsset {
  /** Stock ticker, as on the Desk (TSLA). */
  ticker: string;
  /** Collateral token symbol (TSLAx). */
  symbol: string;
  name: string;
  kind: AssetKind;
  rwaId: string;
  /** Solana mint of the collateral token. */
  mint: string;
  issuer: "xStocks" | "Superstate";
  /** CoinGecko coin id of the collateral token, when CoinGecko lists it as a coin. */
  coinId: string | null;
  treasury?: { entity: string; coin: "bitcoin" | "solana" | "ethereum" };
}

export const CG_ASSETS: CgAsset[] = [
  {
    ticker: "NVDA",
    symbol: "NVDAx",
    name: "NVIDIA",
    kind: "stock",
    rwaId: "nvidia",
    mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
    issuer: "xStocks",
    coinId: "nvidia-xstock",
  },
  {
    ticker: "TSLA",
    symbol: "TSLAx",
    name: "Tesla",
    kind: "stock",
    rwaId: "tesla",
    mint: "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB",
    issuer: "xStocks",
    coinId: "tesla-xstock",
  },
  {
    ticker: "SPY",
    symbol: "SPYx",
    name: "SPDR S&P 500 ETF",
    kind: "etf",
    rwaId: "spdr-s-p-500-etf-trust",
    mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W",
    issuer: "xStocks",
    coinId: "sp500-xstock",
  },
  {
    ticker: "QQQ",
    symbol: "QQQx",
    name: "Invesco QQQ",
    kind: "etf",
    rwaId: "invesco-qqq-etf",
    mint: "Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ",
    issuer: "xStocks",
    coinId: "nasdaq-xstock",
  },
  {
    ticker: "AAPL",
    symbol: "AAPLx",
    name: "Apple",
    kind: "stock",
    rwaId: "apple",
    mint: "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp",
    issuer: "xStocks",
    coinId: "apple-xstock",
  },
  {
    ticker: "GOOGL",
    symbol: "GOOGLx",
    name: "Alphabet",
    kind: "stock",
    rwaId: "alphabet-class-a",
    mint: "XsCPL9dNWBMvFtTmwcCA5v3xWPSMEBCszbQdiLLq6aN",
    issuer: "xStocks",
    coinId: "alphabet-xstock",
  },
  {
    ticker: "META",
    symbol: "METAx",
    name: "Meta Platforms",
    kind: "stock",
    rwaId: "meta-platforms",
    mint: "Xsa62P5mvPszXL1krVUnU5ar38bBSVcWAB6fmPCo5Zu",
    issuer: "xStocks",
    coinId: "meta-xstock",
  },
  {
    ticker: "HOOD",
    symbol: "HOODx",
    name: "Robinhood",
    kind: "stock",
    rwaId: "robinhood-markets",
    mint: "XsvNBAYkrDRNhA7wPHQfX3ZUXZyZLdnCQDfHZ56bzpg",
    issuer: "xStocks",
    coinId: "robinhood-xstock",
  },
  {
    ticker: "CRCL",
    symbol: "CRCLx",
    name: "Circle",
    kind: "stock",
    rwaId: "circle-internet-group",
    mint: "XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1",
    issuer: "xStocks",
    coinId: "circle-xstock",
  },
  {
    ticker: "STRC",
    symbol: "STRCx",
    name: "Strategy STRC Preferred",
    kind: "stock",
    rwaId: "strategy-pp-variable",
    mint: "Xs78JED6PFZxWc2wCEPspZW9kL3Se5J7L5TChKgsidH",
    issuer: "xStocks",
    coinId: "strategy-pp-variable-xstock",
  },
  {
    ticker: "MSTR",
    symbol: "MSTRx",
    name: "Strategy",
    kind: "treasury",
    rwaId: "microstrategy",
    mint: "XsP7xzNPvEHS1m6qfanPUGjNmdnmsLKEoNAnHjdxxyZ",
    issuer: "xStocks",
    coinId: "microstrategy-xstock",
    treasury: { entity: "strategy", coin: "bitcoin" },
  },
  {
    ticker: "FWDI",
    symbol: "FWDI",
    name: "Forward Industries",
    kind: "treasury",
    rwaId: "forward-industries",
    mint: "7GzQgf6DPo6ZANjnbhe9tNCpkGTv3zqHbsDx74jyQf9",
    issuer: "Superstate",
    coinId: null,
    treasury: { entity: "forward-industries", coin: "solana" },
  },
  {
    ticker: "GLXY",
    symbol: "GLXY",
    name: "Galaxy Digital",
    kind: "treasury",
    rwaId: "galaxy-digital",
    mint: "2HehXG149TXuVptQhbiWAWDjbbuCsXSAtLTB5wc2aajK",
    issuer: "Superstate",
    coinId: null,
    treasury: { entity: "galaxy-digital-holdings-ltd", coin: "bitcoin" },
  },
];

/** Resolve "TSLA", "tslax", "TSLAx" or a mint to an asset. */
export function findAsset(key: string | null | undefined): CgAsset | null {
  if (!key) return null;
  const k = decodeURIComponent(key).trim();
  const u = k.toUpperCase();
  return (
    CG_ASSETS.find(
      (a) =>
        a.ticker === u ||
        a.symbol.toUpperCase() === u ||
        a.mint === k ||
        a.rwaId === k.toLowerCase(),
    ) ?? null
  );
}

export function assetHref(a: Pick<CgAsset, "symbol">): string {
  return `/app/asset/${a.symbol}`;
}

export const KIND_LABEL: Record<AssetKind, string> = {
  stock: "Stocks",
  etf: "ETFs",
  treasury: "Treasury companies",
};

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

/** CoinGecko coin ids for the protocol and quote-token logos shown beside loans. */
export const LOGO_COIN_IDS = {
  kamino: "kamino",
  jupiter: "jupiter-exchange-solana",
  usdc: "usd-coin",
  sol: "solana",
  btc: "bitcoin",
  eth: "ethereum",
} as const;
