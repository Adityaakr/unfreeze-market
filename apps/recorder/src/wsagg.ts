import type { WsTrade } from "@unfreeze/coingecko/ws";

interface Bucket {
  trades: number;
  volume: number;
  pv: number;
  lastPrice: number | null;
  lastAt: number;
}

/** Aggregates OnchainTrade events per pool per minute; remembers each pool's last trade time. */
export class TradeAggregator {
  private buckets = new Map<string, Bucket>();
  private readonly lastTrade = new Map<string, number>();
  total = 0;

  add(t: WsTrade): void {
    this.total++;
    const pool = t.pa;
    const b = this.buckets.get(pool) ?? { trades: 0, volume: 0, pv: 0, lastPrice: null, lastAt: 0 };
    const vol = Number(t.vo) || 0;
    const price = Number(t.pu);
    b.trades++;
    b.volume += vol;
    if (Number.isFinite(price) && price > 0) {
      b.pv += price * vol;
      if (t.t >= b.lastAt) {
        b.lastPrice = price;
        b.lastAt = t.t;
      }
    }
    this.buckets.set(pool, b);
    if (t.t > (this.lastTrade.get(pool) ?? 0)) this.lastTrade.set(pool, t.t);
  }

  lastTradeAt(pool: string): Date | null {
    const t = this.lastTrade.get(pool);
    return t ? new Date(t) : null;
  }

  /** Returns and clears the buckets collected since the last drain. */
  drain(): Map<string, Bucket> {
    const out = this.buckets;
    this.buckets = new Map();
    return out;
  }
}
