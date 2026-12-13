/**
 * Text for the called shot: the X post (per-stock call + hash, no wallets) and time labels.
 * Pure, so tests and docs can use it.
 */

export interface PostStock {
  asset: string;
  price: string;
  grade: "A" | "B" | "C";
  noCall: string | null;
  /** Jupiter Lend frozen price per share, if the stock has a Jupiter vault (it prints at T1). */
  jupiterFrozen: string | null;
}

/** Stocks with a Jupiter Lend vault print first (T1); list those, then the rest up to `max`. */
export function postText(stocks: PostStock[], sha256: string, t1Iso: string, max = 6): string {
  const called = stocks.filter((s) => !s.noCall && s.grade !== "C");
  const first = called.filter((s) => s.jupiterFrozen !== null);
  const rest = called.filter((s) => s.jupiterFrozen === null);
  const rows = [...first, ...rest].slice(0, max).map((s) => {
    const step = s.jupiterFrozen
      ? ` (${fmtSigned((Number(s.price) / Number(s.jupiterFrozen) - 1) * 100)} vs frozen)`
      : "";
    return `${s.asset} $${Number(s.price).toFixed(2)}${step}`;
  });
  return [
    `Called shot: the price Solana's lending oracles will print when US stocks reopen ${etLabel(t1Iso)}.`,
    ...rows,
    `sha256 ${sha256}`,
    "Loans it hurts: sealed in the hash, revealed after the reopen.",
    "unfreeze-market.vercel.app/app/called-shot",
  ].join("\n");
}

const fmtSigned = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`;

export function etLabel(iso: string): string {
  return `${new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso))} ET`;
}

export function istLabel(iso: string): string {
  return `${new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso))} IST`;
}

export const shortKey = (s: string) => (s.length > 12 ? `${s.slice(0, 4)}…${s.slice(-4)}` : s);
