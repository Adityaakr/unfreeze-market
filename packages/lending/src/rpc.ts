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

/**
 * Rate limits and transient network errors. @solana/kit's production build replaces the message
 * with "Solana error #8100002; Decode this error ..." (RPC transport HTTP error), so the status
 * code is read from the error's context, not only from the message.
 */
export function isRetryable(err: unknown): boolean {
  const ctx = (err as { context?: { statusCode?: unknown; __code?: unknown } })?.context;
  const status = typeof ctx?.statusCode === "number" ? ctx.statusCode : null;
  if (status !== null) return status === 429 || status >= 500;
  const msg = String((err as { message?: string })?.message ?? err);
  return /429|Too Many Requests|rate limit|ECONNRESET|ETIMEDOUT|fetch failed|503|502|504/i.test(
    msg,
  );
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

/** fetch that retries 429/5xx with exponential backoff (public RPCs throttle per method). */
export const patientFetch: typeof fetch = async (input, init) => {
  let delay = 500;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(input, init);
    if (res.ok || attempt >= 8 || !(res.status === 429 || res.status >= 500)) return res;
    await sleep(delay + Math.random() * 250);
    delay = Math.min(delay * 2, 20_000);
  }
};

/** A web3.js v1 Connection (used by the Jupiter Lend SDKs) with patient backoff. */
export function createConnection(url = rpcUrl()): Connection {
  return new Connection(url, {
    commitment: "confirmed",
    disableRetryOnRateLimit: true,
    fetch: patientFetch as never,
  });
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
