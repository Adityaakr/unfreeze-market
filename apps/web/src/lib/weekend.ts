/**
 * Lightweight weekend-freeze clock for the marketing site and app chrome.
 * Freeze: Friday 20:00 ET → Sunday 21:00 ET (T1; 20:00 before 23/5 trading began on 6 Dec 2026). T2 = Monday 09:30 ET.
 * Ignores market holidays; screens that need the holiday-aware calendar use @unfreeze/engine.
 */
const TZ = "America/New_York";

function etParts(d: Date) {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    hourCycle: "h23",
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  const dow = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday ?? "");
  return {
    y: Number(p.year),
    m: Number(p.month),
    d: Number(p.day),
    h: Number(p.hour),
    min: Number(p.minute),
    dow,
  };
}

/** UTC instant for a wall-clock time in New York (handles DST by iterating on the offset). */
export function etToUtc(y: number, m: number, d: number, h: number, min: number): Date {
  let guess = Date.UTC(y, m - 1, d, h, min);
  for (let i = 0; i < 3; i++) {
    const p = etParts(new Date(guess));
    const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min);
    const target = Date.UTC(y, m - 1, d, h, min);
    guess += target - asUtc;
  }
  return new Date(guess);
}

function addDays(y: number, m: number, d: number, days: number) {
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

export type WeekendClock = {
  frozen: boolean;
  /** Start of the current or next freeze (Friday 20:00 ET). */
  freezeAt: Date;
  /** T1: Sunday 21:00 ET (20:00 before 6 Dec 2026), feed resumes. */
  t1: Date;
  /** T2: Monday 09:30 ET, regular session opens. */
  t2: Date;
};

/** Sunday reopen hour in ET: 21:00 under 23/5 trading (from Sun 6 Dec 2026), 20:00 before. */
function reopenHour(y: number, m: number, d: number): number {
  return Date.UTC(y, m - 1, d) >= Date.UTC(2026, 11, 6) ? 21 : 20;
}

export function weekendClock(now: Date = new Date()): WeekendClock {
  const p = etParts(now);
  // Days back to the most recent Friday.
  const back = (p.dow - 5 + 7) % 7;
  const fri = addDays(p.y, p.m, p.d, -back);
  let freezeAt = etToUtc(fri.y, fri.m, fri.d, 20, 0);
  let sun = addDays(fri.y, fri.m, fri.d, 2);
  let t1 = etToUtc(sun.y, sun.m, sun.d, reopenHour(sun.y, sun.m, sun.d), 0);
  if (now >= t1 || now < freezeAt) {
    // Not inside this freeze: next Friday.
    const nextFri = now < freezeAt ? fri : addDays(fri.y, fri.m, fri.d, 7);
    freezeAt = etToUtc(nextFri.y, nextFri.m, nextFri.d, 20, 0);
    sun = addDays(nextFri.y, nextFri.m, nextFri.d, 2);
    t1 = etToUtc(sun.y, sun.m, sun.d, reopenHour(sun.y, sun.m, sun.d), 0);
  }
  const mon = addDays(sun.y, sun.m, sun.d, 1);
  const t2 = etToUtc(mon.y, mon.m, mon.d, 9, 30);
  const frozen = now >= freezeAt && now < t1;
  return { frozen, freezeAt, t1, t2 };
}

export function fmtCountdown(ms: number): string {
  if (ms <= 0) return "0m";
  const m = Math.floor(ms / 60000);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const mm = m % 60;
  if (d > 0) return `${d}d ${h}h ${mm}m`;
  if (h > 0) return `${h}h ${mm}m`;
  return `${mm}m`;
}
