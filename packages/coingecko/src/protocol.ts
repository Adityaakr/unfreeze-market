/** CoinGecko WebSocket (ActionCable) protocol: channels, message shapes and commands. No socket here. */
export const COINGECKO_WS_URL = "wss://stream.coingecko.com/v1";

export type StreamChannel =
  | "CGSimplePrice"
  | "OnchainSimpleTokenPrice"
  | "OnchainTrade"
  | "OnchainOHLCV"
  | "OnchainPoolStats";

/** CGSimplePrice (C1). */
export interface WsCoinPrice {
  c: "C1";
  i: string;
  vs: string;
  p: number;
  pp?: number;
  m?: number;
  v?: number;
  t: number;
}
/** OnchainSimpleTokenPrice (G1): r = top pool reserve USD, tr = total reserve, pa = top pool. */
export interface WsTokenPrice {
  c: "G1";
  n: string;
  ta: string;
  p: number;
  pp?: number;
  m?: number;
  v?: number;
  r?: number;
  tr?: number;
  pa?: string;
  t: number;
}
/** OnchainTrade (G2): t is unix milliseconds. */
export interface WsTrade {
  c: "G2";
  n: string;
  pa: string;
  tx: string;
  txf?: string;
  bn?: number;
  ty: "b" | "s";
  to: number;
  toq: number;
  vo: number;
  pc?: number;
  pu: number;
  t: number;
}
/** OnchainOHLCV (G3): note the channel key is `ch`; c is the close. */
export interface WsOhlcv {
  ch: "G3";
  n: string;
  pa: string;
  to: "base" | "quote";
  i: string;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  t: number;
}
export interface WsPoolWindow {
  b: number;
  s: number;
  by: number;
  sl: number;
  bvo: number;
  svo: number;
}
/** OnchainPoolStats (G5). */
export interface WsPoolStats {
  c: "G5";
  n: string;
  pa: string;
  m5?: WsPoolWindow;
  m15?: WsPoolWindow;
  m30?: WsPoolWindow;
  h1?: WsPoolWindow;
  h6?: WsPoolWindow;
  h24?: WsPoolWindow;
  t: number;
}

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
  const action =
    sub.channel === "CGSimplePrice" || sub.channel === "OnchainSimpleTokenPrice"
      ? "set_tokens"
      : "set_pools";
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
  ohlcv: (
    network: string,
    pools: string[],
    interval = "1m",
    token: "base" | "quote" = "base",
  ): Subscription => ({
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
  if (m.c === "C1" || m.c === "G1" || m.c === "G2" || m.c === "G5")
    return m as unknown as StreamEvent;
  return null;
}
