/**
 * Display formatting. Engine math uses decimal.js; these helpers only format values that are
 * already computed. A missing value is a dash, never zero (spec reporting rule).
 */
export const DASH = "—";

type Num = number | string | null | undefined;

function toNumber(v: Num): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

export function fmtUsd(v: Num, digits = 2): string {
  const n = toNumber(v);
  if (n === null) return DASH;
  return n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/**
 * $1.2K / $3.4M / $5.6B. Hand-rolled so server (Node ICU) and browser render the same text:
 * Intl compact notation differs between them ("$22.0M" vs "$22M") and breaks hydration.
 */
export function fmtCompactUsd(v: Num): string {
  const n = toNumber(v);
  if (n === null) return DASH;
  const a = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  const units: [number, string][] = [
    [1e12, "T"],
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "K"],
  ];
  for (const [d, u] of units) {
    if (a >= d) {
      const x = a / d;
      const s = x >= 100 ? x.toFixed(0) : x.toFixed(1).replace(/\.0$/, "");
      return `${sign}$${s}${u}`;
    }
  }
  return `${sign}$${a.toFixed(a >= 100 ? 0 : 2)}`;
}

/** Percent from a fraction (0.0123 → "+1.23%"). */
export function fmtPct(v: Num, digits = 2, signed = true): string {
  const n = toNumber(v);
  if (n === null) return DASH;
  const s = (n * 100).toFixed(digits);
  return `${signed && n > 0 ? "+" : ""}${s}%`;
}

export function fmtNum(v: Num, digits = 2): string {
  const n = toNumber(v);
  if (n === null) return DASH;
  return n.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/**
 * Token amount for a balance: thousands separators, no trailing zeros on whole numbers (25,000, not
 * 25,000.00). A fraction keeps at least `minFraction` digits (USDC 12.50) and at most `maxFraction`.
 */
export function fmtAmount(v: Num, maxFraction = 3, minFraction = 0): string {
  const n = toNumber(v);
  if (n === null) return DASH;
  const p = 10 ** maxFraction;
  const whole = Math.round(n * p) % p === 0;
  return n.toLocaleString("en-US", {
    minimumFractionDigits: whole ? 0 : Math.min(minFraction, maxFraction),
    maximumFractionDigits: maxFraction,
  });
}

export function fmtTimeUtc(iso: string | null | undefined): string {
  if (!iso) return DASH;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return DASH;
  return d.toISOString().replace("T", " ").slice(0, 16) + " UTC";
}
