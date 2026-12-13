"use client";

import { useEffect, useMemo, useState } from "react";

export interface LiveTrade {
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

export interface LivePrice {
  priceUsd: number;
  change24h: number | null;
  at: number;
  via: "ws" | "rest";
}

export type StreamStatus = "connecting" | "ws" | "rest" | "offline";

/**
 * Subscribes to /api/cg/stream (CoinGecko WebSocket bridged to server-sent events). The server
 * holds the key; the browser only sees trades and prices. Reconnects on its own.
 */
export function useCgStream(assets: string[], maxTrades = 40) {
  const key = useMemo(() => [...assets].sort().join(","), [assets]);
  const [status, setStatus] = useState<StreamStatus>("connecting");
  const [trades, setTrades] = useState<LiveTrade[]>([]);
  const [prices, setPrices] = useState<Record<string, LivePrice>>({});

  useEffect(() => {
    if (!key || typeof EventSource === "undefined") return;
    const es = new EventSource(`/api/cg/stream?assets=${encodeURIComponent(key)}`);
    es.addEventListener("status", (e) => {
      const d = JSON.parse((e as MessageEvent).data) as { source: "ws" | "rest" };
      setStatus(d.source);
    });
    es.addEventListener("trade", (e) => {
      const t = JSON.parse((e as MessageEvent).data) as LiveTrade;
      setTrades((cur) => {
        if (cur.some((x) => x.tx === t.tx)) return cur;
        return [t, ...cur].sort((a, b) => b.at - a.at).slice(0, maxTrades);
      });
    });
    es.addEventListener("price", (e) => {
      const p = JSON.parse((e as MessageEvent).data) as LivePrice & { mint: string };
      setPrices((cur) => {
        const old = cur[p.mint];
        if (old && old.at > p.at) return cur;
        return {
          ...cur,
          [p.mint]: { priceUsd: p.priceUsd, change24h: p.change24h, at: p.at, via: p.via },
        };
      });
    });
    es.onerror = () => setStatus((s) => (s === "connecting" ? "offline" : s));
    return () => es.close();
  }, [key, maxTrades]);

  return { status, trades, prices };
}
