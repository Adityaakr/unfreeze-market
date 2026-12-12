/**
 * Sliding-window limiter: at most `limit` starts in any `windowMs` window.
 * The Analyst plan allows 500 requests a minute; callers default to a margin below it.
 */
export class RateLimiter {
  private readonly starts: number[] = [];
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly limit: number,
    private readonly windowMs = 60_000,
    private readonly now: () => number = Date.now,
    private readonly sleep: (ms: number) => Promise<void> = (ms) =>
      new Promise((r) => setTimeout(r, ms)),
  ) {
    if (limit < 1) throw new Error("RateLimiter limit must be >= 1");
  }

  /** Resolves when a request may start. Calls are served in order. */
  acquire(): Promise<void> {
    const next = this.queue.then(() => this.waitTurn());
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Requests started in the current window. */
  inWindow(): number {
    this.prune(this.now());
    return this.starts.length;
  }

  private prune(t: number): void {
    while (this.starts.length > 0 && t - (this.starts[0] as number) >= this.windowMs) {
      this.starts.shift();
    }
  }

  private async waitTurn(): Promise<void> {
    for (;;) {
      const t = this.now();
      this.prune(t);
      if (this.starts.length < this.limit) {
        this.starts.push(t);
        return;
      }
      const oldest = this.starts[0] as number;
      await this.sleep(Math.max(1, oldest + this.windowMs - t));
    }
  }
}
