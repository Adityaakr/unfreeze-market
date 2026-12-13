import "server-only";
import { BUDGET, CoinGecko, TtlCache, type RequestEvent } from "@unfreeze/coingecko";

/**
 * One CoinGecko client per server process. The web app's share of the plan's 500 requests a minute
 * is BUDGET.webPerMinute (the recorder takes the rest); every call goes through `cgCached`, which
 * serves one CoinGecko request per key per TTL to every visitor. The key never leaves the server.
 */
export interface CallLogEntry {
  at: number;
  path: string;
  status: number | null;
  ms: number;
  attempts: number;
  error?: string;
}

interface CgState {
  client: CoinGecko | null;
  cache: TtlCache;
  log: CallLogEntry[];
  startedAt: number;
}

const g = globalThis as unknown as { __ufCg?: CgState };

function state(): CgState {
  if (!g.__ufCg) {
    const log: CallLogEntry[] = [];
    const key = process.env.COINGECKO_API_KEY;
    const client = key
      ? new CoinGecko({
          apiKey: key,
          ratePerMinute: Number(process.env.CG_WEB_RATE_PER_MIN || BUDGET.webPerMinute),
          maxRetries: 2,
          timeoutMs: 12_000,
          onRequest: (e: RequestEvent) => {
            log.push({
              at: Date.now(),
              path: e.path,
              status: e.status,
              ms: e.ms,
              attempts: e.attempts,
              error: e.error,
            });
            if (log.length > 300) log.splice(0, log.length - 300);
          },
        })
      : null;
    g.__ufCg = {
      client,
      cache: new TtlCache({ maxEntries: 1500, maxStaleMs: 60 * 60_000 }),
      log,
      startedAt: Date.now(),
    };
  }
  return g.__ufCg;
}

export function cgEnabled(): boolean {
  return state().client !== null;
}

/** Cached CoinGecko read. Throws when there is no key or the call fails with nothing cached. */
export function cgCached<T>(
  key: string,
  ttlSec: number,
  fn: (cg: CoinGecko) => Promise<T>,
): Promise<T> {
  const s = state();
  const client = s.client;
  if (!client) return Promise.reject(new Error("COINGECKO_API_KEY is not set"));
  return s.cache.get(key, ttlSec * 1000, () => fn(client));
}

/** Same as cgCached but resolves null on any failure (sections render a dash instead). */
export async function cgSoft<T>(
  key: string,
  ttlSec: number,
  fn: (cg: CoinGecko) => Promise<T>,
): Promise<T | null> {
  try {
    return await cgCached(key, ttlSec, fn);
  } catch {
    return null;
  }
}

export function cgDiagnostics() {
  const s = state();
  const now = Date.now();
  const lastMinute = s.log.filter((e) => now - e.at < 60_000);
  const byPath = new Map<string, { calls: number; errors: number; ms: number }>();
  for (const e of s.log) {
    const b = byPath.get(e.path) ?? { calls: 0, errors: 0, ms: 0 };
    b.calls++;
    if (e.error) b.errors++;
    b.ms += e.ms;
    byPath.set(e.path, b);
  }
  return {
    enabled: s.client !== null,
    startedAt: new Date(s.startedAt).toISOString(),
    callsLastMinute: lastMinute.length,
    inWindow: s.client?.http.inWindow() ?? 0,
    totals: s.client?.http.stats ?? null,
    cache: { ...s.cache.stats, entries: s.cache.size },
    byPath: [...byPath.entries()]
      .map(([path, b]) => ({
        path,
        calls: b.calls,
        errors: b.errors,
        avgMs: Math.round(b.ms / b.calls),
      }))
      .sort((a, b) => b.calls - a.calls),
    recent: s.log
      .slice(-12)
      .reverse()
      .map((e) => ({ ...e, at: new Date(e.at).toISOString() })),
  };
}
