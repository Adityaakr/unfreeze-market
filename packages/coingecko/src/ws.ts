import WebSocket from "ws";

export const COINGECKO_WS_URL = "wss://stream.coingecko.com/v1";

export type StreamChannel =
  | "CGSimplePrice"
  | "OnchainSimpleTokenPrice"
  | "OnchainTrade"
  | "OnchainOHLCV"
  | "OnchainPoolStats";

/** CGSimplePrice (C1). */
export interface WsCoinPrice { c: "C1"; i: string; vs: string; p: number; pp?: number; m?: number; v?: number; t: number }
/** OnchainSimpleTokenPrice (G1): r = top pool reserve USD, tr = total reserve, pa = top pool. */
export interface WsTokenPrice { c: "G1"; n: string; ta: string; p: number; pp?: number; m?: number; v?: number; r?: number; tr?: number; pa?: string; t: number }
/** OnchainTrade (G2): t is unix milliseconds. */
export interface WsTrade { c: "G2"; n: string; pa: string; tx: string; txf?: string; bn?: number; ty: "b" | "s"; to: number; toq: number; vo: number; pc?: number; pu: number; t: number }
/** OnchainOHLCV (G3): note the channel key is `ch`; c is the close. */
export interface WsOhlcv { ch: "G3"; n: string; pa: string; to: "base" | "quote"; i: string; o: number; h: number; l: number; c: number; v: number; t: number }
export interface WsPoolWindow { b: number; s: number; by: number; sl: number; bvo: number; svo: number }
/** OnchainPoolStats (G5). */
export interface WsPoolStats { c: "G5"; n: string; pa: string; m5?: WsPoolWindow; m15?: WsPoolWindow; m30?: WsPoolWindow; h1?: WsPoolWindow; h6?: WsPoolWindow; h24?: WsPoolWindow; t: number }

export type StreamEvent = WsCoinPrice | WsTokenPrice | WsTrade | WsOhlcv | WsPoolStats;

export interface Subscription {
  channel: StreamChannel;
  /** Fields of the set_tokens / set_pools message, e.g. { "network_id:token_addresses": ["solana:Xs..."] }. */
  data: Record<string, unknown>;
}

export function subscribeCommand(channel: StreamChannel): string {
  return JSON.stringify({ command: "subscribe", identifier: JSON.stringify({ channel }) });
}

export function setCommand(sub: Subscription): string {
  const action = sub.channel === "CGSimplePrice" || sub.channel === "OnchainSimpleTokenPrice" ? "set_tokens" : "set_pools";
  return JSON.stringify({
    command: "message",
    identifier: JSON.stringify({ channel: sub.channel }),
    data: JSON.stringify({ ...sub.data, action }),
  });
}

/** Convenience builders for the five channels. Max 100 items per channel per socket. */
export const subs = {
  coinPrice: (coinIds: string[], vsCurrencies = ["usd"]): Subscription => ({
    channel: "CGSimplePrice",
    data: { coin_id: coinIds, vs_currencies: vsCurrencies },
  }),
  tokenPrice: (network: string, addresses: string[]): Subscription => ({
    channel: "OnchainSimpleTokenPrice",
    data: { "network_id:token_addresses": addresses.map((a) => `${network}:${a}`) },
  }),
  trades: (network: string, pools: string[]): Subscription => ({
    channel: "OnchainTrade",
    data: { "network_id:pool_addresses": pools.map((p) => `${network}:${p}`) },
  }),
  ohlcv: (network: string, pools: string[], interval = "1m", token: "base" | "quote" = "base"): Subscription => ({
    channel: "OnchainOHLCV",
    data: { "network_id:pool_addresses": pools.map((p) => `${network}:${p}`), interval, token },
  }),
  poolStats: (network: string, pools: string[]): Subscription => ({
    channel: "OnchainPoolStats",
    data: { "network_id:pool_addresses": pools.map((p) => `${network}:${p}`) },
  }),
};

export function classify(msg: unknown): StreamEvent | null {
  if (!msg || typeof msg !== "object") return null;
  const m = msg as Record<string, unknown>;
  if (m.ch === "G3") return m as unknown as WsOhlcv;
  if (m.c === "C1" || m.c === "G1" || m.c === "G2" || m.c === "G5") return m as unknown as StreamEvent;
  return null;
}

export interface StreamOptions {
  apiKey: string;
  url?: string;
  subscriptions: Subscription[];
  onEvent: (e: StreamEvent) => void;
  onStatus?: (s: { state: "open" | "closed" | "error" | "subscribed"; detail?: string }) => void;
  maxBackoffMs?: number;
}

/**
 * Reconnecting CoinGecko WebSocket stream (ActionCable protocol). Server pings every 10s;
 * the ws library answers pongs. Reconnects with exponential backoff and resubscribes.
 */
export class CoinGeckoStream {
  private ws: WebSocket | null = null;
  private stopped = false;
  private attempt = 0;
  private timer: NodeJS.Timeout | null = null;
  lastMessageAt = 0;
  messages = 0;

  constructor(private readonly opts: StreamOptions) {
    if (typeof (globalThis as { window?: unknown }).window !== "undefined") {
      throw new Error("CoinGeckoStream is server-only");
    }
  }

  start(): void {
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.ws?.close();
    this.ws = null;
  }

  get connected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  private connect(): void {
    const url = `${this.opts.url ?? COINGECKO_WS_URL}?x_cg_pro_api_key=${encodeURIComponent(this.opts.apiKey)}`;
    const ws = new WebSocket(url);
    this.ws = ws;
    const channels = [...new Set(this.opts.subscriptions.map((s) => s.channel))];
    const confirmed = new Set<string>();

    ws.on("open", () => {
      this.attempt = 0;
      this.opts.onStatus?.({ state: "open" });
      for (const ch of channels) ws.send(subscribeCommand(ch));
    });

    ws.on("message", (raw) => {
      this.lastMessageAt = Date.now();
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        return;
      }
      if (msg.type === "confirm_subscription" && typeof msg.identifier === "string") {
        const ch = (JSON.parse(msg.identifier) as { channel: StreamChannel }).channel;
        if (!confirmed.has(ch)) {
          confirmed.add(ch);
          for (const s of this.opts.subscriptions.filter((x) => x.channel === ch)) ws.send(setCommand(s));
          this.opts.onStatus?.({ state: "subscribed", detail: ch });
        }
        return;
      }
      if (msg.type === "ping" || msg.type === "welcome" || "code" in msg) return;
      const payload = "message" in msg && typeof msg.message === "object" ? msg.message : msg;
      const ev = classify(payload);
      if (ev) {
        this.messages++;
        this.opts.onEvent(ev);
      }
    });

    ws.on("error", (err) => this.opts.onStatus?.({ state: "error", detail: err.message }));
    ws.on("close", (code) => {
      this.opts.onStatus?.({ state: "closed", detail: String(code) });
      if (this.stopped) return;
      const delay = Math.min(this.opts.maxBackoffMs ?? 60_000, 1000 * 2 ** this.attempt++);
      this.timer = setTimeout(() => this.connect(), delay);
    });
  }
}
