import "server-only";
import {
  checkpoints,
  currentOrNextFreeze,
  forecastCutoff,
  forecastCutoffT2,
  forecastRevealAt,
  FORECAST_T2_SCORE_AFTER_SEC,
  type ForecastFile,
  type LoanOutcome,
  type OraclePrint,
  type ReconSummary,
} from "@unfreeze/engine";
import { idleAt, RECORDER_URL } from "@/lib/desk/recorder";
import stamps from "@/data/called-shot.json";

/**
 * The called shot (docs/called-shot.md): the forecast the recorder froze and hashed at the cut-off
 * before an oracle reopen, its reconciliation against the first print, and the minute timeline of
 * one stock around the reopen. Everything comes from the recorder's read API.
 */

export type PublicFile = Omit<ForecastFile, "loans"> & { loans: ForecastFile["loans"] | null };

export interface StoredView {
  /** T1: the Sunday call. T2: the Kamino call. Absent from recorders older than the Kamino call. */
  checkpoint?: "T1" | "T2";
  cutoff: string;
  t1: string;
  t2: string;
  revealAt: string;
  createdAt: string;
  sha256: string;
  revealed: boolean;
  file: PublicFile;
  raw: string | null;
}

export interface ReconView {
  prints: OraclePrint[];
  summary: ReconSummary;
  loans: LoanOutcome[] | null;
  asOf: string;
}

export interface TimelinePoint {
  /** Unix ms. */
  t: number;
  shadow: number | null;
  low: number | null;
  high: number | null;
  /** Per-share oracle price by market key (protocol:market). */
  oracle: Record<string, number>;
}

export interface TimelineMarket {
  key: string;
  label: string;
  protocol: "kamino" | "jupiter";
}

export interface Timeline {
  asset: string;
  from: number;
  to: number;
  points: TimelinePoint[];
  markets: TimelineMarket[];
}

export interface Stamp {
  memoTx: string | null;
  xPost: string | null;
}

/** The Kamino call: locked 09:00 ET on the reopening day, scored on the 10:00 ET oracle reading. */
export interface KaminoCall {
  lockAt: string;
  scoreAt: string;
  /** null until it locks. */
  forecast: StoredView | null;
  recon: ReconView | null;
}

export interface CalledShot {
  /** official: the stored forecast; preview: what the cut-off would hold now (before the first one). */
  kind: "official" | "preview";
  now: string;
  phase: "open" | "frozen" | "between-t1-t2";
  /** The next cut-off and freeze checkpoints, for the countdown. */
  next: { cutoff: string; freezeStart: string; t1: string; revealAt: string; t2: string };
  forecast: StoredView | null;
  preview: { sha256: string; file: PublicFile } | null;
  recon: ReconView | null;
  kamino: KaminoCall;
  memo: { tx: string; verified: boolean | null } | null;
  xPost: string | null;
  timeline: Timeline | null;
  error: string | null;
}

async function get<T>(path: string, timeoutMs = 15_000): Promise<T> {
  const res = await fetch(`${RECORDER_URL}${path}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`recorder ${path}: ${res.status}`);
  return (await res.json()) as T;
}

const iso = (sec: number) => new Date(sec * 1000).toISOString();

const KAMINO_NAMES: Record<string, string> = {
  "5wJeMrUYECGq41fxRESKALVcHnNX26TAWy4W98yULsua": "Kamino xStocks",
  "8BNUWRSibVasaAmhYpBCFpGgMisGKfVAf9ho3Cmf6vjr": "Kamino Sentora",
  CF32kn7AY8X1bW7ZkGcHc4X9ZWTxqKGCJk6QwrQkDcdw: "Kamino Opening Bell",
  B7a2Dmdnfg8zfZX2814d6Xo6ctxs22jnTuCcjTq5KcPD: "Kamino STRCx",
};

interface ShadowRow {
  minute: string;
  price: string | null;
  band_low: string | null;
  band_high: string | null;
}
interface OracleRow {
  minute: string;
  protocol: string;
  market: string;
  account: string;
  price: string | null;
  multiplier: string | null;
  oracle_updated_at?: string | null;
}

/** Minute shadow (recorder-v1) and per-share oracle of each market for one asset over [from, to]. */
export async function loadTimeline(asset: string, from: number, to: number): Promise<Timeline> {
  const q = `asset=${encodeURIComponent(asset)}&from=${iso(from)}&to=${iso(to)}`;
  const [sh, or] = await Promise.all([
    get<{ rows: ShadowRow[] }>(`/api/shadow?${q}`),
    get<{ rows: OracleRow[] }>(`/api/oracle?${q}`, 20_000),
  ]);
  const byMinute = new Map<number, TimelinePoint>();
  const at = (m: string) => {
    const t = new Date(m).getTime();
    let p = byMinute.get(t);
    if (!p) {
      p = { t, shadow: null, low: null, high: null, oracle: {} };
      byMinute.set(t, p);
    }
    return p;
  };
  for (const r of sh.rows) {
    if (r.price === null) continue;
    const p = at(r.minute);
    p.shadow = Number(r.price);
    p.low = r.band_low !== null ? Number(r.band_low) : null;
    p.high = r.band_high !== null ? Number(r.band_high) : null;
  }
  const markets = new Map<string, TimelineMarket>();
  // One account per market (Jupiter has one oracle account per vault, same price).
  const accountOf = new Map<string, string>();
  for (const r of or.rows) {
    if (r.price === null || (r.protocol !== "kamino" && r.protocol !== "jupiter")) continue;
    if (idleAt(r.oracle_updated_at, r.minute)) continue;
    const key = `${r.protocol}:${r.market}`;
    const acc = accountOf.get(key) ?? r.account;
    accountOf.set(key, acc);
    if (acc !== r.account) continue;
    if (!markets.has(key))
      markets.set(key, {
        key,
        protocol: r.protocol,
        label: r.protocol === "jupiter" ? "Jupiter Lend" : (KAMINO_NAMES[r.market] ?? "Kamino"),
      });
    const m = Number(r.multiplier ?? 1) || 1;
    at(r.minute).oracle[key] = Number(r.price) / m;
  }
  const points = [...byMinute.values()].sort((a, b) => a.t - b.t);
  return {
    asset,
    from: from * 1000,
    to: to * 1000,
    points,
    markets: [...markets.values()].sort(
      (a, b) => a.protocol.localeCompare(b.protocol) || a.label.localeCompare(b.label),
    ),
  };
}

/** Check on chain that a memo transaction carries the hash (Memo program log line). */
async function verifyMemo(sig: string, sha256: string): Promise<boolean | null> {
  const rpc = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
  try {
    const res = await fetch(rpc, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getTransaction",
        params: [sig, { encoding: "json", maxSupportedTransactionVersion: 0 }],
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(6_000),
    });
    const j = (await res.json()) as {
      result?: { meta?: { logMessages?: string[]; err?: unknown } } | null;
    };
    if (!j.result) return null;
    if (j.result.meta?.err) return false;
    return (j.result.meta?.logMessages ?? []).some((l) => l.includes(sha256));
  } catch {
    return null;
  }
}

/**
 * The stored Kamino call, or the times of the coming one. It follows the Sunday call's rule: last
 * weekend's stays up through the week and the section turns to the coming call at the next freeze.
 */
async function loadKaminoCall(
  nowSec: number,
  nextW: ReturnType<typeof currentOrNextFreeze>,
): Promise<KaminoCall> {
  const lock = forecastCutoffT2(nextW);
  const coming: KaminoCall = {
    lockAt: iso(lock),
    scoreAt: iso(nextW.t2 + FORECAST_T2_SCORE_AFTER_SEC),
    forecast: null,
    recon: null,
  };
  const f = await get<StoredView>("/api/forecast?checkpoint=T2").catch(() => null);
  // A recorder without the Kamino call ignores the parameter and answers with the Sunday call.
  if (f?.checkpoint !== "T2") return coming;
  if (Date.parse(f.cutoff) / 1000 < lock && nowSec >= nextW.freezeStart) return coming;
  return {
    lockAt: f.cutoff,
    scoreAt: iso(Date.parse(f.t2) / 1000 + FORECAST_T2_SCORE_AFTER_SEC),
    forecast: f,
    recon: await get<ReconView>(
      `/api/forecast/reconcile?cutoff=${encodeURIComponent(f.cutoff)}`,
      25_000,
    ).catch(() => null),
  };
}

const STAMPS = stamps as Record<string, Stamp>;

/**
 * Everything the Called-shot page shows. `asset` picks the timeline (NVDA by default). The window
 * runs from three hours before the cut-off to two hours after T1 (or now, if earlier).
 */
export async function loadCalledShot(asset: string, now = new Date()): Promise<CalledShot> {
  const nowSec = Math.floor(now.getTime() / 1000);
  const c = checkpoints(nowSec);
  // After T2 the engine's window is next weekend's; the countdown wants that one.
  const nextW = currentOrNextFreeze(nowSec);
  const next = {
    cutoff: iso(forecastCutoff(nextW)),
    freezeStart: iso(nextW.freezeStart),
    t1: iso(nextW.t1),
    revealAt: iso(forecastRevealAt(nextW)),
    t2: iso(nextW.t2),
  };
  const kamino = loadKaminoCall(nowSec, nextW);
  const out: CalledShot = {
    kind: "official",
    now: now.toISOString(),
    phase: c.phase,
    next,
    forecast: null,
    preview: null,
    recon: null,
    kamino: await kamino,
    memo: null,
    xPost: null,
    timeline: null,
    error: null,
  };
  try {
    out.forecast = await get<StoredView>("/api/forecast");
  } catch (e) {
    if (!(e instanceof Error && e.message.endsWith("404"))) out.error = String(e);
  }
  // Last weekend's call stays the page through the week (the recorded reopen); once the next
  // freeze starts, the page turns to the coming call.
  if (
    out.forecast &&
    Date.parse(out.forecast.cutoff) < Date.parse(next.cutoff) &&
    nowSec >= nextW.freezeStart
  )
    out.forecast = null;
  let from: number;
  let to: number;
  if (out.forecast) {
    const f = out.forecast;
    const cut = Date.parse(f.cutoff) / 1000;
    const t1 = Date.parse(f.t1) / 1000;
    // Before the reopen: the whole freeze so far. After it: the reopen itself, cut-off - 3 h to
    // T1 + 2 h, so the snap is wide enough to see.
    from = nowSec < t1 ? Math.max(nextW.freezeStart, nowSec - 48 * 3600) : cut - 3 * 3600;
    to = Math.min(nowSec, t1 + 2 * 3600);
    const stamp = STAMPS[new Date(f.cutoff).toISOString()] ?? STAMPS[f.cutoff] ?? null;
    const [recon, memoOk] = await Promise.all([
      get<ReconView>("/api/forecast/reconcile", 25_000).catch(() => null),
      stamp?.memoTx ? verifyMemo(stamp.memoTx, f.sha256) : Promise.resolve(null),
    ]);
    out.recon = recon;
    if (stamp?.memoTx) out.memo = { tx: stamp.memoTx, verified: memoOk };
    out.xPost = stamp?.xPost ?? null;
  } else {
    out.kind = "preview";
    try {
      out.preview = await get<{ sha256: string; file: PublicFile }>(
        "/api/forecast/preview",
        25_000,
      );
    } catch (e) {
      out.error = String(e);
    }
    // The freeze so far, from the recorder's minutes (it returns what it holds in the range).
    from =
      nowSec >= nextW.freezeStart
        ? Math.max(nextW.freezeStart, nowSec - 48 * 3600)
        : nowSec - 6 * 3600;
    to = nowSec;
  }
  try {
    out.timeline = await loadTimeline(asset, from, to);
  } catch (e) {
    out.error = out.error ?? String(e);
  }
  return out;
}
