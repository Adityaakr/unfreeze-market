import "server-only";

type Entry<T> = { at: number; value?: T; pending?: Promise<T> };
const store = new Map<string, Entry<unknown>>();

/**
 * In-process memo with a TTL, request de-duplication and stale-while-revalidate: after the TTL
 * the old value is served while one refresh runs. A failed refresh keeps the old value.
 */
export async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const e = store.get(key) as Entry<T> | undefined;
  const now = Date.now();
  if (e?.value !== undefined && now - e.at < ttlMs) return e.value;
  if (e?.pending) return e.value !== undefined ? e.value : e.pending;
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
  store.set(key, { at: e?.at ?? 0, value: e?.value, pending });
  if (e?.value !== undefined) {
    pending.catch(() => undefined);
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
