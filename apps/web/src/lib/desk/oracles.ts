import "server-only";
import { cached, withTimeout } from "./cache";
import { recorder, type RecLatest } from "./recorder";

/** Collateral symbol (NVDAx, STRCx, FWDI) to the stock ticker the recorder uses (NVDA, STRC, FWDI). */
export function symbolToAsset(symbol: string): string | null {
  const s = symbol.trim();
  if (/^[A-Z]{1,6}x$/.test(s)) return s.slice(0, -1);
  if (/^[A-Z]{1,6}$/.test(s)) return s;
  return null;
}

export const ASSET_NAMES: Record<string, string> = {
  NVDA: "Nvidia",
  TSLA: "Tesla",
  SPY: "S&P 500 ETF",
  QQQ: "Nasdaq-100 ETF",
  AAPL: "Apple",
  GOOGL: "Alphabet",
  META: "Meta",
  HOOD: "Robinhood",
  CRCL: "Circle",
  MSTR: "Strategy",
  FWDI: "Forward Industries",
  GLXY: "Galaxy Digital",
  STRC: "Strategy STRC preferred",
};

export interface OracleRead {
  protocol: "kamino" | "jupiter";
  market: string;
  marketName: string;
  reserve: string;
  symbol: string;
  asset: string;
  pricePerShare: number;
  multiplier: number;
  lastChange: string | null;
  lastRefresh: string | null;
  mode: "frozen" | "live" | "unknown";
  source: string;
  readAt: string;
}

/**
 * Every stock oracle on Kamino and Jupiter Lend, read from chain through @unfreeze/lending (about
 * 15 s for all 24, so cached for 5 minutes and served stale while it refreshes). Falls back to the
 * recorder's latest oracle per asset when the chain read fails.
 */
const CHAIN_WAIT_MS = 6_000;

async function chainReadings(): Promise<OracleRead[]> {
  return cached("oracles:chain", 5 * 60_000, async () => {
    const { readOracleSnapshot } = await import("@unfreeze/lending");
    const r = await withTimeout(readOracleSnapshot(), 45_000, "oracle read");
    return r
      .map((x): OracleRead | null => {
        const asset = symbolToAsset(x.symbol);
        if (!asset) return null;
        return {
          protocol: x.protocol,
          market: x.market,
          marketName: x.marketName,
          reserve: x.reserve,
          symbol: x.symbol,
          asset,
          pricePerShare: Number(x.pricePerShareUsd),
          multiplier: Number(x.multiplier),
          lastChange: x.lastPriceChangeTs
            ? new Date(x.lastPriceChangeTs * 1000).toISOString()
            : null,
          lastRefresh: x.lastRefreshTs ? new Date(x.lastRefreshTs * 1000).toISOString() : null,
          mode: x.mode,
          source: x.source,
          readAt: x.readAt,
        };
      })
      .filter((x): x is OracleRead => x !== null);
  });
}

/** Market names as the chain read gives them (@unfreeze/lending config), for the recorder fallback. */
const MARKET_NAMES: Record<string, string> = {
  "5wJeMrUYECGq41fxRESKALVcHnNX26TAWy4W98yULsua": "xStocks Market",
  "8BNUWRSibVasaAmhYpBCFpGgMisGKfVAf9ho3Cmf6vjr": "Sentora xStocks Market",
  CF32kn7AY8X1bW7ZkGcHc4X9ZWTxqKGCJk6QwrQkDcdw: "Superstate Opening Bell Market",
  B7a2Dmdnfg8zfZX2814d6Xo6ctxs22jnTuCcjTq5KcPD: "STRCx Market",
};

async function recorderReadings(): Promise<OracleRead[]> {
  const latest = await recorder.latest().catch(() => [] as RecLatest[]);
  return latest
    .filter((l) => l.oracle_price)
    .map((l) => ({
      protocol: (l.oracle_protocol?.split(":")[0] ?? "kamino") as "kamino" | "jupiter",
      market: l.oracle_protocol?.split(":")[1] ?? "",
      marketName:
        MARKET_NAMES[l.oracle_protocol?.split(":")[1] ?? ""] ??
        (l.oracle_protocol?.startsWith("jupiter") ? "Jupiter Lend" : "Lending market"),
      reserve: "",
      symbol: l.asset,
      asset: l.asset,
      pricePerShare: Number(l.oracle_price),
      multiplier: 1,
      lastChange: null,
      lastRefresh: l.oracle_updated_at,
      mode: "unknown" as const,
      source:
        "recorder /api/latest oracle_price (Kamino Scope feed or Jupiter vault, read each minute)",
      readAt: l.minute,
    }));
}

/**
 * Every stock oracle on Kamino and Jupiter Lend, read from chain through @unfreeze/lending (about
 * 15 s cold for all 24, so cached for 5 minutes and served stale while it refreshes). A page never
 * waits more than 6 s for it: past that, the recorder's latest oracle per asset is shown while the
 * chain read finishes in the background for the next request.
 */
export async function oracleReadings(): Promise<{ reads: OracleRead[]; fallback: boolean }> {
  const chain = chainReadings();
  chain.catch((e) =>
    console.warn("[desk] chain oracle read failed:", e instanceof Error ? e.message : e),
  );
  const timeout = new Promise<null>((r) => setTimeout(() => r(null), CHAIN_WAIT_MS));
  const reads = await Promise.race([chain.catch(() => null), timeout]);
  if (reads) return { reads, fallback: false };
  return { reads: await recorderReadings(), fallback: true };
}
