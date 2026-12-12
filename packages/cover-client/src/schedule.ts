// Weekend series times. Freeze: Friday 20:00 ET. Settlement: Monday 09:30 ET.
// US market holidays move the settlement; pass the calendar's next open when one
// applies (@unfreeze/engine owns the holiday table).

const ET = "America/New_York";

/** Offset of New York from UTC at `utcMs`, in minutes (e.g. -300 in winter). */
function etOffsetMinutes(utcMs: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: ET,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(new Date(utcMs));
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"));
  return Math.round((asUtc - Math.floor(utcMs / 60_000) * 60_000) / 60_000);
}

/** Unix seconds of a New York wall-clock time. */
export function etToUnix(y: number, month: number, d: number, h: number, mi: number): number {
  const wall = Date.UTC(y, month - 1, d, h, mi);
  let utc = wall - etOffsetMinutes(wall) * 60_000;
  utc = wall - etOffsetMinutes(utc) * 60_000; // settle DST edges
  return Math.floor(utc / 1000);
}

/** New York calendar date of a unix time. */
function etDate(unix: number): { y: number; m: number; d: number; dow: number } {
  const ms = unix * 1000 + etOffsetMinutes(unix * 1000) * 60_000;
  const t = new Date(ms);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), dow: t.getUTCDay() };
}

export interface WeekendSchedule {
  /** Friday 20:00 ET. */
  freezeTs: number;
  /** Sunday 20:00 ET: the oracle resumes (T1). */
  t1Ts: number;
  /** Monday 09:30 ET: the regular open (T2), the settlement time. */
  settleTs: number;
}

/**
 * The weekend that contains `nowUnix`, or the next one if it is a weekday
 * before Friday 20:00 ET.
 */
export function weekendSchedule(nowUnix: number): WeekendSchedule {
  const { y, m, d, dow } = etDate(nowUnix);
  // Days back to this week's Friday (Fri=5). Mon (1) after the open belongs to the next weekend.
  const back = (dow + 7 - 5) % 7;
  const fri = new Date(Date.UTC(y, m - 1, d - back));
  const at = (days: number, h: number, mi: number) => {
    const t = new Date(fri.getTime() + days * 86_400_000);
    return etToUnix(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate(), h, mi);
  };
  let s = { freezeTs: at(0, 20, 0), t1Ts: at(2, 20, 0), settleTs: at(3, 9, 30) };
  if (nowUnix >= s.settleTs || nowUnix < s.freezeTs) {
    // Past Monday's open, or before Friday's freeze: the coming weekend.
    const ahead = nowUnix < s.freezeTs ? 0 : 7;
    s = { freezeTs: at(ahead, 20, 0), t1Ts: at(ahead + 2, 20, 0), settleTs: at(ahead + 3, 9, 30) };
  }
  return s;
}
