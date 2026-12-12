// Stocks covered by the research datasets: every stock accepted as collateral in Kamino's
// xStocks, Sentora xStocks and Superstate Opening Bell markets, and in Jupiter Lend vaults,
// as read from those protocols' public APIs on 2026-12-13.

export interface Asset {
  /** US ticker, also the daily-bar symbol. */
  ticker: string;
  /** CoinGecko RWA id (/rwas/list). */
  rwaId: string;
  /** Solana mint of the wrapper used as lending collateral. */
  mint: string;
  /** Wrapper symbol on Solana. */
  wrapper: string;
  /** Where it is accepted as collateral. */
  markets: string[];
  /** Treasury-company collateral (shadow value comes from the coin model, not token pools). */
  treasuryModel?: boolean;
}

export const ASSETS: Asset[] = [
  { ticker: "NVDA", rwaId: "nvidia", mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh", wrapper: "NVDAx", markets: ["kamino-xstocks", "kamino-sentora", "jupiter-lend"] },
  { ticker: "TSLA", rwaId: "tesla", mint: "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB", wrapper: "TSLAx", markets: ["kamino-xstocks", "jupiter-lend"] },
  { ticker: "SPY", rwaId: "spdr-s-p-500-etf-trust", mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W", wrapper: "SPYx", markets: ["kamino-xstocks", "kamino-sentora", "jupiter-lend"] },
  { ticker: "QQQ", rwaId: "invesco-qqq-etf", mint: "Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ", wrapper: "QQQx", markets: ["kamino-xstocks", "kamino-sentora", "jupiter-lend"] },
  { ticker: "GOOGL", rwaId: "alphabet-class-a", mint: "XsCPL9dNWBMvFtTmwcCA5v3xWPSMEBCszbQdiLLq6aN", wrapper: "GOOGLx", markets: ["kamino-xstocks"] },
  { ticker: "AAPL", rwaId: "apple", mint: "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp", wrapper: "AAPLx", markets: ["kamino-xstocks"] },
  { ticker: "MSTR", rwaId: "microstrategy", mint: "XsP7xzNPvEHS1m6qfanPUGjNmdnmsLKEoNAnHjdxxyZ", wrapper: "MSTRx", markets: ["kamino-xstocks"] },
  { ticker: "HOOD", rwaId: "robinhood-markets", mint: "XsvNBAYkrDRNhA7wPHQfX3ZUXZyZLdnCQDfHZ56bzpg", wrapper: "HOODx", markets: ["kamino-xstocks"] },
  { ticker: "CRCL", rwaId: "circle-internet-group", mint: "XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1", wrapper: "CRCLx", markets: ["kamino-xstocks"] },
  { ticker: "META", rwaId: "meta-platforms", mint: "Xsa62P5mvPszXL1krVUnU5ar38bBSVcWAB6fmPCo5Zu", wrapper: "METAx", markets: ["kamino-xstocks"] },
  { ticker: "FWDI", rwaId: "forward-industries", mint: "7GzQgf6DPo6ZANjnbhe9tNCpkGTv3zqHbsDx74jyQf9", wrapper: "FWDI", markets: ["kamino-opening-bell"], treasuryModel: true },
];

export function asset(ticker: string): Asset {
  const a = ASSETS.find((x) => x.ticker === ticker);
  if (!a) throw new Error(`unknown ticker ${ticker}`);
  return a;
}
