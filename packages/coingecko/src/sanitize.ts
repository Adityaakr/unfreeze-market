/**
 * Shrinks a CoinGecko response into a sample that is safe and small enough to show on a page:
 * arrays are cut to `maxItems` (with a marker of how many were dropped), long strings are cut,
 * nesting is capped, and any field whose name looks like a credential is removed.
 */
export interface SanitizeOptions {
  maxItems?: number;
  maxString?: number;
  maxDepth?: number;
  maxKeys?: number;
}

const SECRET_KEY = /(api[_-]?key|secret|token_key|password|authorization|x-cg-pro)/i;

export function sanitizeSample(value: unknown, opts: SanitizeOptions = {}, depth = 0): unknown {
  const maxItems = opts.maxItems ?? 2;
  const maxString = opts.maxString ?? 160;
  const maxDepth = opts.maxDepth ?? 6;
  const maxKeys = opts.maxKeys ?? 24;
  if (value === null || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "string") {
    return value.length > maxString
      ? `${value.slice(0, maxString)}… (${value.length} chars)`
      : value;
  }
  if (depth >= maxDepth) return Array.isArray(value) ? `[… ${value.length} items]` : "{…}";
  if (Array.isArray(value)) {
    const head = value.slice(0, maxItems).map((v) => sanitizeSample(v, opts, depth + 1));
    if (value.length > maxItems) head.push(`… ${value.length - maxItems} more`);
    return head;
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    const entries = Object.entries(value as Record<string, unknown>).filter(
      ([k]) => !SECRET_KEY.test(k),
    );
    for (const [k, v] of entries.slice(0, maxKeys)) out[k] = sanitizeSample(v, opts, depth + 1);
    if (entries.length > maxKeys) out["…"] = `${entries.length - maxKeys} more fields`;
    return out;
  }
  return null;
}

/** Throws if the text contains the key, so a sample can never leak it. */
export function assertNoKey(text: string, apiKey: string | undefined): void {
  if (apiKey && apiKey.length >= 8 && text.includes(apiKey)) {
    throw new Error("refusing to expose a CoinGecko sample that contains the API key");
  }
}
