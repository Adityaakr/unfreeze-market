import "server-only";

type Entry<T> = { at: number; value?: T; pending?: Promise<T>; pendingAt?: number };
const store = new Map<string, Entry<unknown>>();

/** A refresh still pending after this long is treated as lost and started again. */
const PENDING_MAX_MS = 60_000;

/**
 * Keep a background refresh running after the response is sent. On Cloudflare Workers a request's
 * unfinished promises are cancelled when it ends unless registered with `ctx.waitUntil`, which
 * OpenNext exposes per request under this symbol; elsewhere it is a no-op.
 */
function keepAlive(p: Promise<unknown>): void {
  const cf = (
    globalThis as Record<symbol, { ctx?: { waitUntil?: (p: Promise<unknown>) => void } }>
  )[Symbol.for("__cloudflare-context__")];
  cf?.ctx?.waitUntil?.(p.catch(() => undefined));
}

/**
 * In-process memo with a TTL, request de-duplication and stale-while-revalidate: after the TTL
 * the old value is served while one refresh runs. A failed refresh keeps the old value.
 */
export async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const e = store.get(key) as Entry<T> | undefined;
  const now = Date.now();
  if (e?.value !== undefined && now - e.at < ttlMs) return e.value;
  if (e?.pending && now - (e.pendingAt ?? 0) < PENDING_MAX_MS)
    return e.value !== undefined ? e.value : e.pending;
  const pending = fn().then(
    (value) => {
      store.set(key, { at: Date.now(), value });
      return value;
    },
    (err) => {
      const cur = store.get(key) as Entry<T> | undefined;
      if (cur) delete cur.pending;
      throw err;
    },
  );
  store.set(key, { at: e?.at ?? 0, value: e?.value, pending, pendingAt: now });
  if (e?.value !== undefined) {
    pending.catch(() => undefined);
    keepAlive(pending);
    return e.value;
  }
  return pending;
}

/** Reject after `ms`. */
export function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${what} timed out after ${ms / 1000}s`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

/** Drop a cached value (for example a partial read that should be retried). */
export function invalidate(key: string): void {
  const e = store.get(key);
  if (e && !e.pending) store.delete(key);
}
