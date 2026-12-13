import "server-only";
import { checkpoints as engineCheckpoints, isIdleOracle } from "@unfreeze/engine";
import drop from "@/data/replay/2026-11-07-drop.json";
import rally from "@/data/replay/2026-11-14-rally.json";
import preopen from "@/data/replay/2026-11-23-preopen.json";
import liveSnapshot from "@/data/demo/replay-live.json";
import { cached } from "@/lib/desk/cache";
import { RECORDER_URL } from "@/lib/desk/recorder";
import type { Clock, DataMode, Grade } from "@/lib/desk/types";
import { ASSET_LIST } from "@/lib/logos";
import { loadLenderFull } from "@/lib/lender/server";
import type {
  Checkpoint,
  EventSummary,
  LiveLoan,
  LiveRun,
  ReplayEvent,
  TimelineRow,
} from "./types";

/** Past weekends, oldest first (the order the screen tells them). */
export const EVENTS: ReplayEvent[] = [drop, rally, preopen] as unknown as ReplayEvent[];
export const LIVE_ID = "live";

export function eventSummaries(): EventSummary[] {
  return EVENTS.map((e) => ({ id: e.id, title: e.title, question: e.question, times: e.times }));
}

export function getEvent(id: string): ReplayEvent | null {
  return EVENTS.find((e) => e.id === id) ?? null;
}

interface LiveSnapshot {
  takenAt: string;
  runs: Record<string, LiveRun>;
}
const SNAP = liveSnapshot as unknown as LiveSnapshot;
export const LIVE_DEMO_TAKEN_AT = SNAP.takenAt;

const iso = (sec: number) => new Date(sec * 1000).toISOString();

/** This weekend's window; between T2 and the next freeze, the weekend that just ended. */
export function weekendClock(now: Date): Clock {
  const sec = Math.floor(now.getTime() / 1000);
  let c = engineCheckpoints(sec);
  if (sec < c.window.freezeStart) c = engineCheckpoints(c.window.freezeStart - 7 * 86_400 + 3_600);
  return {
    now: now.toISOString(),
    phase: engineCheckpoints(sec).phase,
    freezeStart: iso(c.window.freezeStart),
    t1: iso(c.window.t1),
    t2: iso(c.window.t2),
  };
}

interface RecShadowRow {
  minute: string;
  price: string;
  band_low: string;
  band_high: string;
  grade: Grade;
  sources: number;
  oracle_price: string | null;
  oracle_protocol: string | null;
  /** When the recorded oracle last updated (recorder detail); absent on older recorder builds. */
  oracle_updated_at?: string | null;
}

/**
 * Rows recorded before the recorder read Kamino's Scope feed (13 Dec 2026) can carry an idle
 * reserve's months-old cached price (Opening Bell GLXY: $21.05 from 8 Oct). Such an oracle is not
 * a freeze: drop it, the same rule the Desk uses (isIdleOracle).
 */
function withoutIdleOracle(r: RecShadowRow): RecShadowRow {
  if (!r.oracle_price || !r.oracle_updated_at) return r;
  const at = Math.floor(new Date(r.oracle_updated_at).getTime() / 1000);
  const minute = Math.floor(new Date(r.minute).getTime() / 1000);
  return Number.isFinite(at) && isIdleOracle(at, minute) ? { ...r, oracle_price: null } : r;
}

const num = (s: string | null | undefined): number | null => {
  if (s === null || s === undefined || s === "") return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
};

async function shadowSeries(asset: string, from: string): Promise<RecShadowRow[]> {
  return cached(`replay:shadow:${asset}:${from}`, 60_000, async () => {
    const res = await fetch(
      `${RECORDER_URL}/api/shadow?asset=${encodeURIComponent(asset)}&from=${encodeURIComponent(from)}`,
      { cache: "no-store", signal: AbortSignal.timeout(15_000) },
    );
    if (!res.ok) throw new Error(`recorder /api/shadow: ${res.status}`);
    return ((await res.json()) as { rows: RecShadowRow[] }).rows.map(withoutIdleOracle);
  });
}

/** Minute rows → one row per 5 minutes (the last minute of each bucket). */
function bucket(rows: RecShadowRow[]): TimelineRow[] {
  const by = new Map<string, RecShadowRow>();
  for (const r of rows) {
    const d = new Date(r.minute);
    d.setUTCMinutes(Math.floor(d.getUTCMinutes() / 5) * 5, 0, 0);
    by.set(d.toISOString(), r);
  }
  return [...by.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([t, r]) => [
      t,
      num(r.price),
      num(r.band_low),
      num(r.band_high),
      r.sources ?? null,
      num(r.oracle_price),
    ]);
}

function checkpoint(key: "T1" | "T2", at: string, rows: RecShadowRow[], now: Date): Checkpoint {
  const atMs = new Date(at).getTime();
  const passed = now.getTime() >= atMs;
  const before = [...rows].reverse().find((r) => new Date(r.minute).getTime() <= atMs) ?? null;
  const oracleBefore = num(before?.oracle_price);
  let after: RecShadowRow | null = null;
  if (passed && oracleBefore !== null)
    after =
      rows.find(
        (r) =>
          new Date(r.minute).getTime() > atMs &&
          new Date(r.minute).getTime() <= atMs + 4 * 3_600_000 &&
          num(r.oracle_price) !== null &&
          Math.abs(num(r.oracle_price)! / oracleBefore - 1) > 1e-6,
      ) ?? null;
  const oracleAfter = num(after?.oracle_price);
  const shadowAt = num(before?.price);
  return {
    key,
    at,
    passed,
    oracleBefore,
    oracleAfter,
    changedAt: after?.minute ?? null,
    stepPct: oracleBefore && oracleAfter ? oracleAfter / oracleBefore - 1 : null,
    shadowAt,
    errorPct: shadowAt && oracleAfter ? shadowAt / oracleAfter - 1 : null,
  };
}

async function buildLive(asset: string, now = new Date()): Promise<LiveRun> {
  const clock = weekendClock(now);
  const [rows, lender] = await Promise.all([
    shadowSeries(asset, clock.freezeStart),
    loadLenderFull("live", "all"),
  ]);
  if (rows.length === 0) throw new Error(`the recorder has no ${asset} series this weekend`);
  const last = rows[rows.length - 1]!;
  const holders = lender.allPositions.filter((p) => p.assets.includes(asset));
  const loans: LiveLoan[] = holders
    .map((p) => {
      const r = p.ratios.find((x) => x.asset === asset);
      return {
        id: p.id,
        owner: p.owner,
        marketName: p.marketName,
        protocol: p.protocol,
        debtUsd: p.debtUsd,
        healthNow: p.health.now,
        share: r?.share ?? 0,
        healthShadow: p.health.shadow,
        openHref: p.openHref,
      };
    })
    .filter((l) => l.healthNow !== null)
    .sort((a, b) => (a.healthShadow ?? 99) - (b.healthShadow ?? 99));
  const meaningful = loans.filter((l) => l.debtUsd >= 100);
  return {
    mode: "live",
    clock,
    asset,
    name: ASSET_LIST.find((a) => a.asset === asset)?.name ?? asset,
    assets: ASSET_LIST.map((a) => a.asset),
    oracleMarket: last.oracle_protocol,
    grade: last.grade ?? null,
    recorderStart: rows[0]?.minute ?? null,
    points: rows.length,
    timeline: bucket(rows),
    checkpoints: [checkpoint("T1", clock.t1, rows, now), checkpoint("T2", clock.t2, rows, now)],
    loans: meaningful.slice(0, 12),
    loanCount: holders.length,
    loanDebtUsd: holders.reduce((s, l) => s + l.debtUsd, 0),
    belowOneAtShadow: loans.filter((l) => l.healthShadow !== null && l.healthShadow < 1).length,
    watchAtShadow: loans.filter(
      (l) => l.healthShadow !== null && l.healthShadow >= 1 && l.healthShadow < 1.15,
    ).length,
    loansAsOf: lender.data.loansAsOf,
    notice: lender.data.notice,
  };
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

function demoLive(asset: string, notice: string | null): LiveRun | null {
  const run = SNAP.runs[asset] ?? SNAP.runs.NVDA ?? null;
  if (!run) return null;
  const n =
    notice ??
    (SNAP.runs[asset]
      ? null
      : `Demo mode recorded ${Object.keys(SNAP.runs).join(", ")}; showing NVDA.`);
  return { ...run, mode: "demo", notice: n };
}

export function assetParam(v: string | string[] | null | undefined): string {
  const s = (Array.isArray(v) ? v[0] : v)?.toUpperCase();
  return s && ASSET_LIST.some((a) => a.asset === s) ? s : "NVDA";
}

export async function loadLive(mode: DataMode, asset: string): Promise<LiveRun | null> {
  if (mode === "demo") return demoLive(asset, null);
  try {
    return await cached(`replay:live:${asset}`, 60_000, () => buildLive(asset));
  } catch (e) {
    return demoLive(asset, `Live recorder read failed (${msg(e)}). Showing the recorded snapshot.`);
  }
}
