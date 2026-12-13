import WebSocket from "ws";

import {
  COINGECKO_WS_URL,
  classify,
  setCommand,
  subscribeCommand,
  type StreamChannel,
  type StreamEvent,
  type Subscription,
} from "./protocol";

export * from "./protocol";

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
          for (const s of this.opts.subscriptions.filter((x) => x.channel === ch))
            ws.send(setCommand(s));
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
