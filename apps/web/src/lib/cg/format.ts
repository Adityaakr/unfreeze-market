import { DASH } from "@/lib/format";

/**
 * Compact USD without Intl's compact notation, whose output differs between Node and browsers
 * (hydration mismatches): $1.2K, $15.0M, $2.66B, $1.80T.
 */
export function compactUsd(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return DASH;
  const a = Math.abs(v);
  const sign = v < 0 ? "-" : "";
  const units: [number, string][] = [
    [1e12, "T"],
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "K"],
  ];
  for (const [n, u] of units) {
    if (a >= n) {
      const x = a / n;
      return `${sign}$${x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2)}${u}`;
    }
  }
  return `${sign}$${a >= 1 ? a.toFixed(2) : a.toFixed(4)}`;
}
