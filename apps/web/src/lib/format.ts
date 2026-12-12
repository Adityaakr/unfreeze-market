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

export function fmtCompactUsd(v: Num): string {
  const n = toNumber(v);
  if (n === null) return DASH;
  return n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    notation: "compact",
    maximumFractionDigits: 1,
  });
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

export function fmtTimeUtc(iso: string | null | undefined): string {
  if (!iso) return DASH;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return DASH;
  return d.toISOString().replace("T", " ").slice(0, 16) + " UTC";
}
