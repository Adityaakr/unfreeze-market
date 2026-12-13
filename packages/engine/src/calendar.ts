/**
 * US equity market calendar (NYSE/Nasdaq) for 2026-2027 and the oracle freeze checkpoints.
 *
 * Times are Unix seconds (UTC). Eastern Time is computed with the US DST rule in force since 2007:
 * EDT (UTC-4) from the second Sunday of March 02:00 local to the first Sunday of November 02:00 local,
 * EST (UTC-5) otherwise.
 */

/** A calendar date in Eastern Time. month is 1-12. */
export interface EtDate {
  year: number;
  month: number;
  day: number;
}

/** Full-day closures, YYYY-MM-DD in ET. */
export const US_MARKET_HOLIDAYS: Readonly<Record<string, string>> = {
  "2026-01-01": "New Year's Day",
  "2026-01-19": "Martin Luther King Jr. Day",
  "2026-02-16": "Washington's Birthday",
  "2026-04-03": "Good Friday",
  "2026-05-25": "Memorial Day",
  "2026-06-19": "Juneteenth",
  "2026-07-03": "Independence Day (observed)",
  "2026-09-07": "Labor Day",
  "2026-11-26": "Thanksgiving Day",
  "2026-12-25": "Christmas Day",
  "2027-01-01": "New Year's Day",
  "2027-01-18": "Martin Luther King Jr. Day",
  "2027-02-15": "Washington's Birthday",
  "2027-03-26": "Good Friday",
  "2027-05-31": "Memorial Day",
  "2027-06-18": "Juneteenth (observed)",
  "2027-07-05": "Independence Day (observed)",
  "2027-09-06": "Labor Day",
  "2027-11-25": "Thanksgiving Day",
  "2027-12-24": "Christmas Day (observed)",
};

/** Early closes: the regular session ends at 13:00 ET. */
export const US_MARKET_EARLY_CLOSES: Readonly<Record<string, string>> = {
  "2026-11-27": "Day after Thanksgiving",
  "2026-12-24": "Christmas Eve",
  "2027-11-26": "Day after Thanksgiving",
};

export const CALENDAR_FIRST_YEAR = 2026;
export const CALENDAR_LAST_YEAR = 2027;

/** Session times in ET, minutes after midnight. */
export const SESSION = {
  /** Regular session open, 09:30. */
  regularOpen: 9 * 60 + 30,
  /** Regular session close, 16:00 (13:00 on early-close days). */
  regularClose: 16 * 60,
  earlyClose: 13 * 60,
  /** End of the post-market and start of the overnight session, 20:00. The equity feed's freeze edge. */
  overnightStart: 20 * 60,
  /** Sunday reopen under 23/5 trading (since 2026-12-06): 21:00, after the 20:00-21:00 daily break. */
  reopen23x5: 21 * 60,
} as const;

/** First ET date of 23/5 trading: from here the week reopens at 21:00 ET, not 20:00 (docs/decisions.md). */
export const TWENTY_THREE_FIVE_SINCE = "2026-12-06";

/** ET minutes at which trading (and the equity feed) resumes on the day before trading day `next`. */
export function reopenMinutes(dayBeforeNext: EtDate): number {
  return etDateKey(dayBeforeNext) >= TWENTY_THREE_FIVE_SINCE
    ? SESSION.reopen23x5
    : SESSION.overnightStart;
}

const DAY = 86_400;

export function etDateKey(d: EtDate): string {
  return `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
}

/** Day of week, 0 = Sunday. */
export function weekday(d: EtDate): number {
  return new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay();
}

export function addDays(d: EtDate, n: number): EtDate {
  const t = new Date(Date.UTC(d.year, d.month - 1, d.day + n));
  return { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate() };
}

/** The n-th (1-based) given weekday of a month. */
function nthWeekday(year: number, month: number, dow: number, n: number): number {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  return 1 + ((dow - first + 7) % 7) + (n - 1) * 7;
}

/** True when US Eastern daylight time is in force at the given ET wall-clock time. */
export function isEtDst(d: EtDate, minutes: number): boolean {
  const startDay = nthWeekday(d.year, 3, 0, 2); // second Sunday of March
  const endDay = nthWeekday(d.year, 11, 0, 1); // first Sunday of November
  if (d.month < 3 || d.month > 11) return false;
  if (d.month > 3 && d.month < 11) return true;
  if (d.month === 3) return d.day > startDay || (d.day === startDay && minutes >= 120);
  // November: DST until 02:00 local on the first Sunday (01:00-02:00 is ambiguous; treat as EDT).
  return d.day < endDay || (d.day === endDay && minutes < 120);
}

/** UTC offset of ET in hours (-4 or -5). */
export function etOffsetHours(d: EtDate, minutes: number): number {
  return isEtDst(d, minutes) ? -4 : -5;
}

/** Convert an ET wall-clock time to Unix seconds. */
export function etToUnix(d: EtDate, minutes: number): number {
  const off = etOffsetHours(d, minutes);
  return Date.UTC(d.year, d.month - 1, d.day, 0, minutes) / 1000 - off * 3600;
}

/** Convert Unix seconds to the ET date and minutes after ET midnight. */
export function unixToEt(sec: number): { date: EtDate; minutes: number } {
  // Try EST first, then check whether the resulting wall time is in DST.
  for (const off of [-5, -4]) {
    const local = new Date((sec + off * 3600) * 1000);
    const date = {
      year: local.getUTCFullYear(),
      month: local.getUTCMonth() + 1,
      day: local.getUTCDate(),
    };
    const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
    if (etOffsetHours(date, minutes) === off) return { date, minutes };
  }
  // Inside the spring-forward gap the EST reading is the consistent one.
  const local = new Date((sec - 5 * 3600) * 1000);
  return {
    date: { year: local.getUTCFullYear(), month: local.getUTCMonth() + 1, day: local.getUTCDate() },
    minutes: local.getUTCHours() * 60 + local.getUTCMinutes(),
  };
}

function assertCovered(d: EtDate): void {
  if (d.year < CALENDAR_FIRST_YEAR || d.year > CALENDAR_LAST_YEAR + 1) {
    throw new Error(
      `market calendar covers ${CALENDAR_FIRST_YEAR}-${CALENDAR_LAST_YEAR}, got ${d.year}`,
    );
  }
}

export function isHoliday(d: EtDate): boolean {
  return etDateKey(d) in US_MARKET_HOLIDAYS;
}

export function isTradingDay(d: EtDate): boolean {
  assertCovered(d);
  const w = weekday(d);
  return w !== 0 && w !== 6 && !isHoliday(d);
}

export interface TradingSession {
  date: EtDate;
  /** Regular open, Unix seconds. */
  open: number;
  /** Regular close, Unix seconds (13:00 ET on early-close days). */
  close: number;
  earlyClose: boolean;
  /** 20:00 ET on the trading day: end of post-market. */
  postClose: number;
}

export function tradingSession(d: EtDate): TradingSession | null {
  if (!isTradingDay(d)) return null;
  const early = etDateKey(d) in US_MARKET_EARLY_CLOSES;
  return {
    date: d,
    open: etToUnix(d, SESSION.regularOpen),
    close: etToUnix(d, early ? SESSION.earlyClose : SESSION.regularClose),
    earlyClose: early,
    postClose: etToUnix(d, SESSION.overnightStart),
  };
}

export function nextTradingDay(d: EtDate): EtDate {
  let n = addDays(d, 1);
  for (let i = 0; i < 10 && !isTradingDay(n); i++) n = addDays(n, 1);
  return n;
}

export function previousTradingDay(d: EtDate): EtDate {
  let p = addDays(d, -1);
  for (let i = 0; i < 10 && !isTradingDay(p); i++) p = addDays(p, -1);
  return p;
}

/**
 * One oracle freeze: from 20:00 ET on the last trading day before a market closure to the reopen on
 * the calendar day before the next trading day (T1), with the regular open of that trading day as T2.
 * The reopen is 21:00 ET under 23/5 trading (from 2026-12-06) and 20:00 ET before it.
 * A normal weekend gives Fri 20:00 -> Sun 21:00 (T1) -> Mon 09:30 (T2). A Monday holiday moves T1 to
 * Mon 21:00 and T2 to Tue 09:30; a Friday holiday moves the freeze start to Thursday 20:00.
 */
export interface FreezeWindow {
  /** Last trading day before the closure (ET). */
  lastTradingDay: EtDate;
  /** Next trading day after the closure (ET). */
  nextTradingDay: EtDate;
  /** Freeze start, Unix seconds (20:00 ET on the last trading day). */
  freezeStart: number;
  /** T1: trading resumes and the feed publishes again (21:00 ET the day before the next trading day; 20:00 before 2026-12-06). */
  t1: number;
  /** T2: regular session open of the next trading day. */
  t2: number;
  /** Days with no session between the two trading days, ET keys. */
  closedDays: string[];
}

function windowAfter(last: EtDate): FreezeWindow | null {
  const next = nextTradingDay(last);
  const before = addDays(next, -1);
  if (etDateKey(before) === etDateKey(last)) return null; // consecutive trading days: no freeze
  const closed: string[] = [];
  for (let d = addDays(last, 1); etDateKey(d) !== etDateKey(next); d = addDays(d, 1))
    closed.push(etDateKey(d));
  return {
    lastTradingDay: last,
    nextTradingDay: next,
    freezeStart: etToUnix(last, SESSION.overnightStart),
    t1: etToUnix(before, reopenMinutes(before)),
    t2: etToUnix(next, SESSION.regularOpen),
    closedDays: closed,
  };
}

/**
 * The freeze window that contains `nowSec`, or else the next one to start. A window "contains" now
 * from its freeze start until T2, so the projection keeps both checkpoints in view until the open.
 */
export function currentOrNextFreeze(nowSec: number): FreezeWindow {
  const { date } = unixToEt(nowSec);
  // Look back far enough to catch a long holiday weekend already in progress.
  let d = addDays(date, -6);
  for (let i = 0; i < 40; i++) {
    if (d.year >= CALENDAR_FIRST_YEAR && isTradingDay(d)) {
      const w = windowAfter(d);
      if (w && nowSec < w.t2) return w;
    }
    d = addDays(d, 1);
  }
  throw new Error("no freeze window found within 40 days");
}

export type FreezePhase = "open" | "frozen" | "between-t1-t2";

export interface Checkpoints {
  window: FreezeWindow;
  /** open: before the freeze starts; frozen: between freeze start and T1; between-t1-t2: feed live, before the open. */
  phase: FreezePhase;
  /** Seconds until T1 and T2 (negative once passed). */
  secondsToT1: number;
  secondsToT2: number;
  /** Seconds since the freeze began (0 before it starts). */
  secondsFrozen: number;
}

export function checkpoints(nowSec: number): Checkpoints {
  const w = currentOrNextFreeze(nowSec);
  const phase: FreezePhase =
    nowSec < w.freezeStart ? "open" : nowSec < w.t1 ? "frozen" : "between-t1-t2";
  return {
    window: w,
    phase,
    secondsToT1: w.t1 - nowSec,
    secondsToT2: w.t2 - nowSec,
    secondsFrozen: Math.max(0, Math.min(nowSec, w.t1) - w.freezeStart),
  };
}

/** True when the equity feed is expected to hold its last value (inside a freeze, before T1). */
export function isFeedFrozen(nowSec: number): boolean {
  return checkpoints(nowSec).phase === "frozen";
}

/** Every freeze window whose freeze start falls in [fromSec, toSec), oldest first. */
export function freezeWindowsBetween(fromSec: number, toSec: number): FreezeWindow[] {
  const out: FreezeWindow[] = [];
  let d = addDays(unixToEt(fromSec).date, -1);
  const end = unixToEt(toSec).date;
  for (let i = 0; i < 800 && etDateKey(d) <= etDateKey(end); i++) {
    if (d.year >= CALENDAR_FIRST_YEAR && d.year <= CALENDAR_LAST_YEAR && isTradingDay(d)) {
      const w = windowAfter(d);
      if (w && w.freezeStart >= fromSec && w.freezeStart < toSec) out.push(w);
    }
    d = addDays(d, 1);
  }
  return out;
}

export const SECONDS_PER_DAY = DAY;
