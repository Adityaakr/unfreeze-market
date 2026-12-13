// Series times come from the engine's US market calendar (holidays included):
// freeze at 20:00 ET on the last trading day, settlement at the next regular open (T2).
import { currentOrNextFreeze } from "@unfreeze/engine";

export interface SeriesWindow {
  /** Freeze start (Friday 20:00 ET on a normal weekend), unix seconds. */
  freezeTs: number;
  /** T1: the oracle resumes (Sunday 21:00 ET since 6 Dec 2026, 20:00 before), unix seconds. */
  t1Ts: number;
  /** T2: the regular open (Monday 09:30 ET), the settlement time, unix seconds. */
  settleTs: number;
}

/** The freeze window containing `nowUnix` (until its T2), or the next one. */
export function seriesWindow(nowUnix: number): SeriesWindow {
  const w = currentOrNextFreeze(nowUnix);
  return { freezeTs: w.freezeStart, t1Ts: w.t1, settleTs: w.t2 };
}
