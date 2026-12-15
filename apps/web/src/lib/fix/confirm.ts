import "server-only";

export interface SignatureStatus {
  status: "confirmed" | "failed" | "pending";
  err?: string;
  slot?: number;
}

/** Longest wait for one RPC, headers and body. Public RPCs sometimes accept a call and never answer. */
export const RPC_TIMEOUT_MS = 4_000;

/**
 * Asked when the configured RPC stalls, throttles or errors. Keyless, and it answers Cloudflare
 * Workers. Where it is also the configured RPC (Cloudflare), this is a second try.
 */
const FALLBACK_RPC = "https://solana-rpc.publicnode.com";

const rpcUrls = () => [
  process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com",
  FALLBACK_RPC,
];

async function askRpc(url: string, signature: string, timeoutMs: number): Promise<SignatureStatus> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "getSignatureStatuses",
      params: [[signature], { searchTransactionHistory: true }],
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = (await res.json()) as {
    result?: { value: ({ err: unknown; confirmationStatus?: string; slot: number } | null)[] };
    error?: { message: string };
  };
  if (j.error) throw new Error(j.error.message);
  if (!j.result) throw new Error("no result");
  const st = j.result.value[0];
  if (!st) return { status: "pending" };
  if (st.err) return { status: "failed", err: JSON.stringify(st.err), slot: st.slot };
  if (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")
    return { status: "confirmed", slot: st.slot };
  return { status: "pending", slot: st.slot };
}

/**
 * Status of a mainnet signature. Each RPC gets `timeoutMs`, so the call always settles within
 * `timeoutMs` times the number of RPCs; it throws only when none of them answered.
 */
export async function confirmSignature(
  signature: string,
  { urls = rpcUrls(), timeoutMs = RPC_TIMEOUT_MS }: { urls?: string[]; timeoutMs?: number } = {},
): Promise<SignatureStatus> {
  const reasons: string[] = [];
  for (const url of urls) {
    try {
      return await askRpc(url, signature, timeoutMs);
    } catch (e) {
      const timedOut = e instanceof Error && e.name === "TimeoutError";
      reasons.push(
        timedOut
          ? `no answer in ${timeoutMs / 1000} s`
          : e instanceof Error
            ? e.message
            : String(e),
      );
    }
  }
  throw new Error(
    `Solana RPC did not return the signature status (${reasons.join("; ")}). Try again.`,
  );
}
