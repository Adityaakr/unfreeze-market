import "server-only";
import { cached, withTimeout } from "./cache";
import { idleAt, RECORDER_URL, recorder, type RecLatest } from "./recorder";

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

interface RecOracleRow {
  minute: string;
  protocol: string;
  market: string;
  account: string;
  symbol: string;
  price: string | null;
  oracle_updated_at: string | null;
  multiplier: string | null;
  /** Jupiter Lend vault id and borrow token (recorder extra). */
  vault_id?: string | null;
  borrow_token?: string | null;
}

const FALLBACK_SOURCE =
  "Unfreeze recorder /api/oracle (Kamino Scope feed or Jupiter Lend vault, read each minute)";

/** Minutes of oracle history read per asset: longer than the 30-minute frozen threshold. */
const MODE_WINDOW_MIN = 40;
const FROZEN_AFTER_MS = 30 * 60_000;

/**
 * Every market's oracle for one asset from the recorder's last 40 minutes: the latest row per
 * account, with the last price change and the mode read off the minute series (the recorder reads
 * the same Scope feed and Jupiter vaults each minute). Unchanged for the whole window means frozen
 * with the change time unknown (before the window); changed inside it gives the change minute.
 */
async function recorderAssetReadings(asset: string): Promise<OracleRead[]> {
  const rows = await cached(`oracles:rec:${asset}`, 60_000, async () => {
    const from = new Date(Date.now() - MODE_WINDOW_MIN * 60_000).toISOString();
    const res = await fetch(
      `${RECORDER_URL}/api/oracle?asset=${encodeURIComponent(asset)}&from=${encodeURIComponent(from)}`,
      { cache: "no-store", signal: AbortSignal.timeout(5_000) },
    );
    if (!res.ok) throw new Error(`recorder /api/oracle: ${res.status}`);
    return ((await res.json()) as { rows: RecOracleRow[] }).rows;
  });
  const byAccount = new Map<string, RecOracleRow[]>();
  for (const r of rows) {
    if (r.price === null || (r.protocol !== "kamino" && r.protocol !== "jupiter")) continue;
    const list = byAccount.get(r.account) ?? [];
    list.push(r);
    byAccount.set(r.account, list);
  }
  const out: OracleRead[] = [];
  for (const list of byAccount.values()) {
    list.sort((a, b) => (a.minute < b.minute ? -1 : a.minute > b.minute ? 1 : 0));
    const r = list[list.length - 1];
    if (!r || idleAt(r.oracle_updated_at, r.minute)) continue;
    // The run of minutes at the latest price, walking back.
    let i = list.length - 1;
    while (i > 0 && list[i - 1]?.price === r.price) i--;
    const changed = i > 0;
    const first = list[0];
    const span = first ? new Date(r.minute).getTime() - new Date(first.minute).getTime() : 0;
    const lastChange = changed ? (list[i]?.minute ?? null) : null;
    const mode: OracleRead["mode"] = changed
      ? new Date(r.minute).getTime() - new Date(lastChange ?? r.minute).getTime() > FROZEN_AFTER_MS
        ? "frozen"
        : "live"
      : span > FROZEN_AFTER_MS
        ? "frozen"
        : "unknown";
    const jup = r.protocol === "jupiter";
    const mult = Number(r.multiplier ?? 1) || 1;
    out.push({
      protocol: jup ? "jupiter" : "kamino",
      // Jupiter Lend: one market per vault, as the chain read reports it.
      market: jup ? r.account : r.market,
      marketName: jup
        ? r.vault_id && r.borrow_token
          ? `Jupiter Lend ${r.symbol}/${r.borrow_token} #${r.vault_id}`
          : `Jupiter Lend ${r.symbol} vault`
        : (MARKET_NAMES[r.market] ?? "Kamino"),
      reserve: r.account,
      symbol: r.symbol,
      asset,
      pricePerShare: Number(r.price) / mult,
      multiplier: mult,
      lastChange,
      lastRefresh: r.oracle_updated_at,
      mode,
      source:
        changed || mode !== "frozen"
          ? FALLBACK_SOURCE
          : `${FALLBACK_SOURCE}; unchanged for the last ${MODE_WINDOW_MIN} min`,
      readAt: r.minute,
    });
  }
  return out;
}

async function recorderReadings(): Promise<OracleRead[]> {
  const latest = await recorder.latest().catch(() => [] as RecLatest[]);
  const out = await Promise.all(
    latest.map(async (l) => {
      const all = await recorderAssetReadings(l.asset).catch(() => [] as OracleRead[]);
      if (all.length || !l.oracle_price) return all;
      // Last resort: the reference oracle the recorder used for the gap.
      const market = l.oracle_protocol?.split(":")[1] ?? "";
      return [
        {
          protocol: (l.oracle_protocol?.split(":")[0] ?? "kamino") as "kamino" | "jupiter",
          market,
          marketName:
            MARKET_NAMES[market] ??
            (l.oracle_protocol?.startsWith("jupiter") ? "Jupiter Lend" : "Kamino"),
          reserve: "",
          symbol: l.asset,
          asset: l.asset,
          pricePerShare: Number(l.oracle_price),
          multiplier: 1,
          lastChange: null,
          lastRefresh: l.oracle_updated_at,
          mode: "unknown" as const,
          source: "recorder /api/latest oracle_price",
          readAt: l.minute,
        },
      ];
    }),
  );
  return out.flat();
}

/**
 * Every stock oracle on Kamino and Jupiter Lend. By default from the recorder, which reads the same
 * Scope feed and Jupiter vaults every minute: no chain read per web instance (that read took about
 * 15 s of decoding for all 24 and was most of the web app's server CPU). With ORACLE_SOURCE=chain
 * (and not on the Cloudflare build, which has no lending SDKs) the web server reads the chain
 * itself through @unfreeze/lending, cached for 5 minutes; a page never waits more than 6 s for it
 * and shows the recorder's readings meanwhile.
 */
export async function oracleReadings(): Promise<{ reads: OracleRead[]; fallback: boolean }> {
  if (
    process.env.ORACLE_SOURCE !== "chain" ||
    process.env.NEXT_PUBLIC_UNFREEZE_HOST === "cloudflare"
  )
    return { reads: await recorderReadings(), fallback: false };
  const chain = chainReadings();
  chain.catch((e) =>
    console.warn("[desk] chain oracle read failed:", e instanceof Error ? e.message : e),
  );
  const timeout = new Promise<null>((r) => setTimeout(() => r(null), CHAIN_WAIT_MS));
  const reads = await Promise.race([chain.catch(() => null), timeout]);
  if (reads) return { reads, fallback: false };
  return { reads: await recorderReadings(), fallback: true };
}
