/** New York wall-clock parts for an instant. */
export function nyParts(d: Date): { weekday: number; hour: number; minute: number } {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(f.formatToParts(d).map((p) => [p.type, p.value]));
  const days: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { weekday: days[parts.weekday as string] ?? 0, hour: Number(parts.hour), minute: Number(parts.minute) };
}

/**
 * True from Friday 19:00 ET (an hour before the freeze) to Monday 10:30 ET (an hour after T2).
 * Inside this window the recorder ticks every minute. Holidays are handled by the engine's
 * calendar; the recorder only uses this to save API credits on ordinary weekdays.
 */
export function inFreezeWindow(d: Date): boolean {
  const { weekday, hour, minute } = nyParts(d);
  const m = hour * 60 + minute;
  if (weekday === 5) return m >= 19 * 60;
  if (weekday === 6 || weekday === 0) return true;
  if (weekday === 1) return m < 10 * 60 + 30;
  return false;
}

export function floorMinute(d: Date): Date {
  return new Date(Math.floor(d.getTime() / 60_000) * 60_000);
}
