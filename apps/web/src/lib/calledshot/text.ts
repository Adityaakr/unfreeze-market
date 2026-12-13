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
export function postText(
  stocks: PostStock[],
  sha256: string,
  t1Iso: string,
  revealIso: string,
  max = 6,
): string {
  const called = stocks.filter((s) => !s.noCall && s.grade !== "C");
  const first = called.filter((s) => s.jupiterFrozen !== null);
  const rest = called.filter((s) => s.jupiterFrozen === null);
  const rows = [...first, ...rest].slice(0, max).map((s) => {
    const step = s.jupiterFrozen
      ? ` (${fmtSigned((Number(s.price) / Number(s.jupiterFrozen) - 1) * 100)} vs frozen)`
      : "";
    return `${s.asset} $${Number(s.price).toFixed(2)}${step}`;
  });
  // Jupiter Lend's Chainlink feed resumed at 20:00 ET on 6 Dec, an hour before the exchanges' 23/5
  // reopen (docs/called-shot.md), so the post names the oracle's time, not the exchanges'.
  return [
    `Called shot: what Solana's lending oracles print when they reopen, ${etLabel(t1Iso)} (${istTime(t1Iso)} IST).`,
    ...rows,
    `Loans it hurts: sealed in the hash, out ${etLabel(revealIso)}.`,
    `sha256 ${sha256}`,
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

export function istTime(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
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
