/** Minimal Solana JSON-RPC client (no web3.js): the recorder only needs a few read calls. */
export class SolanaRpc {
  calls = 0;
  constructor(private readonly url: string, private readonly timeoutMs = 60_000) {}

  async call<T>(method: string, params: unknown[]): Promise<T> {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      this.calls++;
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
        try {
          const res = await fetch(this.url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
            signal: ctrl.signal,
          });
          if (res.status === 429 || res.status >= 500) throw new Error(`rpc ${method} http ${res.status}`);
          const body = (await res.json()) as { result?: T; error?: { message: string } };
          if (body.error) throw new Error(`rpc ${method}: ${body.error.message}`);
          return body.result as T;
        } finally {
          clearTimeout(timer);
        }
      } catch (e) {
        lastErr = e;
        await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  }

  /** Raw account data for up to 100 accounts per call (chunked). */
  async getMultipleAccounts(keys: string[]): Promise<{ slot: number; accounts: (Buffer | null)[] }> {
    const out: (Buffer | null)[] = [];
    let slot = 0;
    for (let i = 0; i < keys.length; i += 100) {
      const chunk = keys.slice(i, i + 100);
      const r = await this.call<{ context: { slot: number }; value: ({ data: [string, string] } | null)[] }>(
        "getMultipleAccounts",
        [chunk, { encoding: "base64" }],
      );
      slot = r.context.slot;
      for (const a of r.value) out.push(a ? Buffer.from(a.data[0], "base64") : null);
    }
    return { slot, accounts: out };
  }

  async getMultipleParsed(keys: string[]): Promise<(Record<string, unknown> | null)[]> {
    const out: (Record<string, unknown> | null)[] = [];
    for (let i = 0; i < keys.length; i += 100) {
      const r = await this.call<{ value: ({ data: { parsed?: Record<string, unknown> } } | null)[] }>(
        "getMultipleAccounts",
        [keys.slice(i, i + 100), { encoding: "jsonParsed" }],
      );
      for (const a of r.value) out.push(a?.data?.parsed ?? null);
    }
    return out;
  }

  async getProgramAccounts(
    program: string,
    filters: unknown[],
    dataSlice?: { offset: number; length: number },
  ): Promise<{ pubkey: string; data: Buffer }[]> {
    const r = await this.call<{ pubkey: string; account: { data: [string, string] } }[]>("getProgramAccounts", [
      program,
      { encoding: "base64", filters, ...(dataSlice ? { dataSlice } : {}) },
    ]);
    return r.map((x) => ({ pubkey: x.pubkey, data: Buffer.from(x.account.data[0], "base64") }));
  }
}

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function base58(buf: Uint8Array): string {
  let n = 0n;
  for (const b of buf) n = n * 256n + BigInt(b);
  let s = "";
  while (n > 0n) {
    s = B58[Number(n % 58n)] + s;
    n /= 58n;
  }
  for (const b of buf) {
    if (b !== 0) break;
    s = "1" + s;
  }
  return s;
}

export function readPubkey(buf: Buffer, offset: number): string {
  return base58(buf.subarray(offset, offset + 32));
}

export function readU128(buf: Buffer, offset: number): bigint {
  return buf.readBigUInt64LE(offset) + (buf.readBigUInt64LE(offset + 8) << 64n);
}

/** Kamino stores scaled fractions as u128 with 60 fractional bits. Returns a decimal string. */
export function sfToString(sf: bigint): string {
  const SCALE = 1n << 60n;
  const int = sf / SCALE;
  const frac = sf % SCALE;
  // 18 decimal places is enough for USD values.
  const fracDec = (frac * 10n ** 18n) / SCALE;
  return `${int}.${fracDec.toString().padStart(18, "0")}`.replace(/\.?0+$/, "") || "0";
}
