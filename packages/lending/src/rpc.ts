import {
  createDefaultRpcTransport,
  createSolanaRpcFromTransport,
  type RpcTransport,
} from "@solana/kit";
import { Connection } from "@solana/web3.js";
import { DEFAULT_RPC_URL } from "./config.js";

export function rpcUrl(): string {
  return process.env.SOLANA_RPC_URL || DEFAULT_RPC_URL;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function isRetryable(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message ?? err);
  return /429|Too Many Requests|rate limit|ECONNRESET|ETIMEDOUT|fetch failed|503|502|504/i.test(msg);
}

/** Wraps a transport with exponential backoff on rate limits and transient network errors. */
export function withBackoff(transport: RpcTransport, maxRetries = 6): RpcTransport {
  return (async <T>(config: Parameters<RpcTransport>[0]) => {
    let delay = 500;
    for (let attempt = 0; ; attempt++) {
      try {
        return await transport<T>(config);
      } catch (err) {
        if (attempt >= maxRetries || !isRetryable(err)) throw err;
        await sleep(delay + Math.random() * 250);
        delay = Math.min(delay * 2, 15_000);
      }
    }
  }) as RpcTransport;
}

/** A @solana/kit RPC (used by klend-sdk) with backoff. */
export function createRpc(url = rpcUrl()) {
  return createSolanaRpcFromTransport(withBackoff(createDefaultRpcTransport({ url })));
}

export type KitRpc = ReturnType<typeof createRpc>;

/** A web3.js v1 Connection (used by the Jupiter Lend SDKs). web3.js retries 429s itself. */
export function createConnection(url = rpcUrl()): Connection {
  return new Connection(url, { commitment: "confirmed", disableRetryOnRateLimit: false });
}

/** fetch JSON with backoff on 429/5xx. */
export async function fetchJson<T>(url: string, init?: RequestInit, maxRetries = 4): Promise<T> {
  let delay = 500;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, init);
    if (res.ok) return (await res.json()) as T;
    if (attempt >= maxRetries || !(res.status === 429 || res.status >= 500)) {
      const body = await res.text().catch(() => "");
      throw new Error(`GET ${url} failed: ${res.status} ${body.slice(0, 200)}`);
    }
    await sleep(delay);
    delay *= 2;
  }
}
