import { checkpoints, oracleMode } from "@unfreeze/engine";
import type { Clock, MarketMode } from "./types";

const iso = (sec: number) => new Date(sec * 1000).toISOString();

/** Freeze window and checkpoints from the engine's holiday-aware calendar. */
export function clockAt(now: Date): Clock {
  const sec = Math.floor(now.getTime() / 1000);
  const c = checkpoints(sec);
  return {
    now: now.toISOString(),
    phase: c.phase,
    freezeStart: iso(c.window.freezeStart),
    t1: iso(c.window.t1),
    t2: iso(c.window.t2),
  };
}

/** Freeze (cliff) or lag mode of one market's oracle, from the time its price last changed. */
export function marketMode(lastChange: string | null, fallback: MarketMode, now: Date): MarketMode {
  if (!lastChange) return fallback;
  return oracleMode(
    Math.floor(new Date(lastChange).getTime() / 1000),
    Math.floor(now.getTime() / 1000),
  );
}

export function hoursUntil(iso: string, now: Date): number {
  return (new Date(iso).getTime() - now.getTime()) / 3_600_000;
}
