/**
 * In-process TTL cache with request de-duplication and stale-while-revalidate, so a page that
 * many people open spends one CoinGecko call per TTL. After the TTL the old value is served while
 * a single refresh runs; a failed refresh keeps the old value until `maxStaleMs`.
 */
export interface CacheStats {
  hits: number;
  misses: number;
  stale: number;
  errors: number;
}

interface Entry<T> {
  at: number;
  value?: T;
  pending?: Promise<T>;
}

export class TtlCache {
  readonly stats: CacheStats = { hits: 0, misses: 0, stale: 0, errors: 0 };
  private readonly store = new Map<string, Entry<unknown>>();

  constructor(
    private readonly opts: { maxEntries?: number; maxStaleMs?: number; now?: () => number } = {},
  ) {}

  private now(): number {
    return (this.opts.now ?? Date.now)();
  }

  get size(): number {
    return this.store.size;
  }

  /** Age in ms of the cached value for `key`, or null. */
  age(key: string): number | null {
    const e = this.store.get(key);
    return e?.value === undefined ? null : this.now() - e.at;
  }

  async get<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
    const e = this.store.get(key) as Entry<T> | undefined;
    const now = this.now();
    const maxStale = this.opts.maxStaleMs ?? 30 * 60_000;
    if (e?.value !== undefined && now - e.at < ttlMs) {
      this.stats.hits++;
      return e.value;
    }
    const usable = e?.value !== undefined && now - e.at < ttlMs + maxStale;
    if (e?.pending) {
      if (usable) {
        this.stats.stale++;
        return e.value as T;
      }
      return e.pending;
    }
    this.stats.misses++;
    const pending = fn().then(
      (value) => {
        this.store.set(key, { at: this.now(), value });
        this.evict();
        return value;
      },
      (err: unknown) => {
        this.stats.errors++;
        const cur = this.store.get(key) as Entry<T> | undefined;
        if (cur) delete cur.pending;
        if (cur && cur.value === undefined) this.store.delete(key);
        throw err;
      },
    );
    this.store.set(key, { at: e?.at ?? 0, value: e?.value, pending });
    if (usable) {
      this.stats.stale++;
      pending.catch(() => undefined);
      return e!.value as T;
    }
    return pending;
  }

  delete(key: string): void {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  private evict(): void {
    const max = this.opts.maxEntries ?? 2000;
    if (this.store.size <= max) return;
    const oldest = [...this.store.entries()]
      .filter(([, v]) => !v.pending)
      .sort((a, b) => a[1].at - b[1].at)
      .slice(0, this.store.size - max);
    for (const [k] of oldest) this.store.delete(k);
  }
}
