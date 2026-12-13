import "server-only";
import {
  COINGECKO_WS_URL,
  classify,
  setCommand,
  subs,
  subscribeCommand,
  type StreamChannel,
  type Subscription,
} from "@unfreeze/coingecko/protocol";
import { mapTrades, num } from "@unfreeze/coingecko";
import { cgCached } from "./server";

/**
 * CoinGecko WebSocket → server-sent events bridge. One socket per server process (Node 22's
 * built-in WebSocket) subscribes to OnchainTrade for the pools and OnchainSimpleTokenPrice for the
 * mints that open pages ask for, and fans events out to every listener. The key stays on the
 * server. When the socket is not live (no key, refused, or still connecting) each listener is fed
 * by cached REST polls instead, so the page keeps ticking either way.
 */
export type LiveEvent =
  | {
      type: "trade";
      mint: string;
      pool: string | null;
      kind: "buy" | "sell";
      priceUsd: number | null;
      volumeUsd: number | null;
      amount: number | null;
      at: number;
      tx: string;
      via: "ws" | "rest";
    }
  | {
      type: "price";
      mint: string;
      priceUsd: number;
      change24h: number | null;
      at: number;
      via: "ws" | "rest";
    }
  | { type: "status"; source: "ws" | "rest"; detail?: string };

interface Listener {
  mints: Set<string>;
  /** pool address → mint */
  pools: Map<string, string>;
  send: (e: LiveEvent) => void;
}

const MAX_ITEMS = 60;
const IDLE_CLOSE_MS = 90_000;

class Hub {
  private ws: WebSocket | null = null;
  private live = false;
  private confirmed = new Set<StreamChannel>();
  private tokens = new Set<string>();
  private pools = new Set<string>();
  private listeners = new Set<Listener>();
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private retryAt = 0;
  lastMessageAt = 0;
  messages = 0;

  get isLive(): boolean {
    return this.live;
  }

  add(l: Listener): () => void {
    this.listeners.add(l);
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    for (const m of l.mints) if (this.tokens.size < MAX_ITEMS) this.tokens.add(m);
    for (const p of l.pools.keys()) if (this.pools.size < MAX_ITEMS) this.pools.add(p);
    this.ensure();
    this.pushSubscriptions();
    return () => {
      this.listeners.delete(l);
      if (this.listeners.size === 0) {
        this.idleTimer = setTimeout(() => this.close(), IDLE_CLOSE_MS);
      }
    };
  }

  private ensure(): void {
    const key = process.env.COINGECKO_API_KEY;
    if (!key || this.ws || typeof WebSocket === "undefined" || Date.now() < this.retryAt) return;
    if (process.env.CG_WEB_WS === "0") return;
    const ws = new WebSocket(`${COINGECKO_WS_URL}?x_cg_pro_api_key=${encodeURIComponent(key)}`);
    this.ws = ws;
    this.confirmed.clear();
    ws.addEventListener("open", () => {
      ws.send(subscribeCommand("OnchainTrade"));
      ws.send(subscribeCommand("OnchainSimpleTokenPrice"));
    });
    ws.addEventListener("message", (m) =>
      this.onMessage(typeof m.data === "string" ? m.data : String(m.data)),
    );
    const down = (detail: string) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.live = false;
      this.retryAt = Date.now() + 30_000;
      this.broadcast({ type: "status", source: "rest", detail });
    };
    ws.addEventListener("close", (e) => down(`socket closed ${e.code}`));
    ws.addEventListener("error", () => down("socket error"));
  }

  private close(): void {
    const ws = this.ws;
    this.ws = null;
    this.live = false;
    this.tokens.clear();
    this.pools.clear();
    ws?.close();
  }

  private subsFor(ch: StreamChannel): Subscription | null {
    if (ch === "OnchainTrade" && this.pools.size) return subs.trades("solana", [...this.pools]);
    if (ch === "OnchainSimpleTokenPrice" && this.tokens.size)
      return subs.tokenPrice("solana", [...this.tokens]);
    return null;
  }

  private pushSubscriptions(): void {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    for (const ch of this.confirmed) {
      const s = this.subsFor(ch);
      if (s) ws.send(setCommand(s));
    }
  }

  private onMessage(raw: string): void {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
    if (msg.type === "confirm_subscription" && typeof msg.identifier === "string") {
      const ch = (JSON.parse(msg.identifier) as { channel: StreamChannel }).channel;
      this.confirmed.add(ch);
      const s = this.subsFor(ch);
      if (s) this.ws?.send(setCommand(s));
      if (!this.live) {
        this.live = true;
        this.broadcast({ type: "status", source: "ws" });
      }
      return;
    }
    if (msg.type === "ping" || msg.type === "welcome" || "code" in msg) return;
    const payload = "message" in msg && typeof msg.message === "object" ? msg.message : msg;
    const ev = classify(payload);
    if (!ev) return;
    this.lastMessageAt = Date.now();
    this.messages++;
    if ("c" in ev && ev.c === "G2") {
      for (const l of this.listeners) {
        const mint = l.pools.get(ev.pa);
        if (!mint) continue;
        l.send({
          type: "trade",
          mint,
          pool: ev.pa,
          kind: ev.ty === "b" ? "buy" : "sell",
          priceUsd: num(ev.pu),
          volumeUsd: num(ev.vo),
          amount: num(ev.to),
          at: ev.t,
          tx: ev.tx,
          via: "ws",
        });
      }
    } else if ("c" in ev && ev.c === "G1") {
      for (const l of this.listeners) {
        if (!l.mints.has(ev.ta)) continue;
        l.send({
          type: "price",
          mint: ev.ta,
          priceUsd: ev.p,
          change24h: num(ev.pp),
          at: ev.t * (ev.t < 1e12 ? 1000 : 1),
          via: "ws",
        });
      }
    }
  }

  private broadcast(e: LiveEvent): void {
    for (const l of this.listeners) l.send(e);
  }

  diagnostics() {
    return {
      live: this.live,
      listeners: this.listeners.size,
      tokens: this.tokens.size,
      pools: this.pools.size,
      messages: this.messages,
      lastMessageAt: this.lastMessageAt ? new Date(this.lastMessageAt).toISOString() : null,
    };
  }
}

const g = globalThis as unknown as { __ufCgHub?: Hub };
export function hub(): Hub {
  g.__ufCgHub ??= new Hub();
  return g.__ufCgHub;
}

/** REST snapshot for a listener: newest trades per mint and current prices (shared cache). */
export async function restSnapshot(mints: string[]): Promise<LiveEvent[]> {
  const out: LiveEvent[] = [];
  const [prices, ...trades] = await Promise.all([
    cgCached(`live:price:${[...mints].sort().join(",")}`, 15, (cg) =>
      cg.onchainTokenPrice("solana", mints),
    ).catch(() => null),
    ...mints.map((m) =>
      cgCached(`trades:${m}`, 20, async (cg) =>
        mapTrades((await cg.tokenTrades("solana", m)).data, m, 60),
      ).catch(() => null),
    ),
  ]);
  const a = prices?.data?.attributes;
  for (const m of mints) {
    const p = num(a?.token_prices?.[m]);
    if (p !== null) {
      const ts = num(a?.last_trade_timestamp?.[m]);
      out.push({
        type: "price",
        mint: m,
        priceUsd: p,
        change24h: num(a?.h24_price_change_percentage?.[m]),
        at: ts ? ts * 1000 : Date.now(),
        via: "rest",
      });
    }
  }
  mints.forEach((m, i) => {
    for (const t of (trades[i] ?? []).slice(0, 25).reverse()) {
      out.push({
        type: "trade",
        mint: m,
        pool: t.pool,
        kind: t.kind,
        priceUsd: t.priceUsd,
        volumeUsd: t.volumeUsd,
        amount: t.amount,
        at: Date.parse(t.at),
        tx: t.tx,
        via: "rest",
      });
    }
  });
  return out;
}

export type { Listener };
