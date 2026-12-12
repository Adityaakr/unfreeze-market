// New York wall-clock helpers (DST-aware through Intl), no dependencies.

const fmt = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  weekday: "short",
});

export interface NyParts {
  date: string; // YYYY-MM-DD
  hour: number;
  minute: number;
  weekday: string; // Mon..Sun
}

export function nyParts(ms: number): NyParts {
  const p: Record<string, string> = {};
  for (const part of fmt.formatToParts(new Date(ms))) p[part.type] = part.value;
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    hour: Number(p.hour),
    minute: Number(p.minute),
    weekday: p.weekday ?? "",
  };
}

/** UTC epoch ms of a New York wall-clock time. */
export function nyToUtc(date: string, hour: number, minute = 0): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const naive = Date.UTC(y, m - 1, d, hour, minute);
  // New York is UTC-4 or UTC-5; try both and keep the one that round-trips.
  for (const off of [4, 5]) {
    const guess = naive + off * 3_600_000;
    const p = nyParts(guess);
    if (p.date === date && p.hour === hour && p.minute === minute) return guess;
  }
  throw new Error(`no UTC instant for NY ${date} ${hour}:${minute}`);
}

export function isoUtc(ms: number): string {
  return new Date(ms).toISOString().replace(".000Z", "Z");
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function weekdayOf(date: string): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 Sun .. 6 Sat
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

export const HOUR = 3_600_000;
export const MINUTE = 60_000;
