import { createHash } from "node:crypto";
import {
  buildForecast,
  canonicalJson,
  currentOrNextFreeze,
  forecastCutoff,
  forecastCutoffT2,
  forecastRevealAt,
  forecastRevealAtT2,
  forecastWindow,
  publicForecast,
  firstPrint,
  reconcileForecast,
  reconcileLoans,
  scoringPrint,
  FORECAST_T2_SCORE_AFTER_SEC,
  type ForecastCheckpoint,
  type ForecastFile,
  type FreezeWindow,
  type LoanInput,
  type OraclePrint,
  type OracleInput,
  type RecorderQuote,
  type RecorderShadow,
} from "@unfreeze/engine";
import { ASSETS, KAMINO_MARKETS } from "./config";
import type { Db } from "./db";

/**
 * The called shot (docs/called-shot.md): at the cut-off before an oracle reopen, build the forecast
 * from what this recorder holds for that minute, hash its canonical JSON and store the exact bytes.
 * The per-loan table is served only after the reveal time; the hash covers it from the start.
 */

export const RECORDER_PUBLIC_URL = "https://recorder-production-0e34e716.up.railway.app";

export const sha256Hex = (s: string): string =>
  createHash("sha256").update(s, "utf8").digest("hex");

const LOOKBACK = "15 minutes";

/** Everything buildForecast needs, read from the tables as of `cutoff`. */
export async function loadForecastFile(
  db: Db,
  w: FreezeWindow,
  cutoff: number,
  checkpoint: ForecastCheckpoint = "T1",
): Promise<ForecastFile> {
  const at = new Date(cutoff * 1000);
  const quotes: Record<string, { minute: string | null; rows: RecorderQuote[] }> = {};
  await Promise.all(
    ASSETS.map(async ({ asset }) => {
      const m = await db.query<{ minute: Date | null }>(
        `select max(minute) as minute from quotes where asset = $1 and minute <= $2 and minute > $2::timestamptz - interval '${LOOKBACK}'`,
        [asset, at],
      );
      const minute = m.rows[0]?.minute ?? null;
      if (!minute) return;
      const r = await db.query<RecorderQuote>(
        `select source, venue, instrument, price_usd::text, multiplier::text, weight_usd::text,
                to_char(observed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as observed_at, stale, anomaly
         from quotes where asset = $1 and minute = $2 order by source, venue, instrument, price_usd`,
        [asset, minute],
      );
      quotes[asset] = { minute: minute.toISOString(), rows: r.rows };
    }),
  );
  const sh = await db.query<RecorderShadow & { minute: Date }>(
    `select distinct on (asset) asset, minute, price::text, band_low::text, band_high::text, grade, sources
     from shadow_prices where method = 'recorder-v1' and minute <= $1 and minute > $1::timestamptz - interval '${LOOKBACK}' and price is not null
     order by asset, minute desc`,
    [at],
  );
  const recorderShadow: Record<string, RecorderShadow> = {};
  for (const r of sh.rows)
    recorderShadow[r.asset] = { ...r, minute: new Date(r.minute).toISOString() };

  const or = await db.query<{
    asset: string;
    protocol: string;
    market: string;
    account: string;
    symbol: string;
    price: string;
    mint: string | null;
    minute: Date;
  }>(
    `select distinct on (protocol, market, account) asset, protocol, market, account, symbol, price::text, mint, minute
     from oracle_prices where minute <= $1 and minute > $1::timestamptz - interval '${LOOKBACK}' and asset is not null and price is not null
     order by protocol, market, account, minute desc`,
    [at],
  );
  // The multiplier in force at the cut-off: the pending one once its effective time has passed.
  const mm = await db.query<{ mint: string; multiplier: string }>(
    `select distinct on (mint) mint,
            (case when new_multiplier is not null and new_multiplier_effective_at is not null
                       and new_multiplier_effective_at > to_timestamp(0) and new_multiplier_effective_at <= $1
                  then new_multiplier else multiplier end)::text as multiplier
     from mint_multipliers where minute <= $1 order by mint, minute desc`,
    [at],
  );
  const mult = new Map(mm.rows.map((r) => [r.mint, r.multiplier]));
  const oracles: OracleInput[] = or.rows
    .filter((r) => r.protocol === "kamino" || r.protocol === "jupiter")
    .map((r) => ({
      asset: r.asset,
      protocol: r.protocol as "kamino" | "jupiter",
      market: r.market,
      account: r.account,
      symbol: r.symbol,
      price: r.price,
      multiplier: (r.mint && mult.get(r.mint)) || "1",
      minute: new Date(r.minute).toISOString(),
    }));

  const ln = await db.query<LoanInput & { minute: Date }>(
    `with latest as (select protocol, max(minute) as minute from loans where minute <= $1 and minute > $1::timestamptz - interval '2 hours' group by protocol)
     select l.minute, l.protocol, l.market, l.account, l.owner, l.collateral, l.debt, l.debt_value_usd::text,
            l.bf_adjusted_debt_usd::text, l.liquidation_borrow_usd::text, l.extra
     from loans l join latest on l.protocol = latest.protocol and l.minute = latest.minute
     order by l.protocol, l.account`,
    [at],
  );
  const loans: LoanInput[] = ln.rows.map((r) => ({
    ...r,
    minute: new Date(r.minute).toISOString(),
  }));

  const marketNames: Record<string, string> = Object.fromEntries(
    KAMINO_MARKETS.map((m) => [m.market, `Kamino ${m.name}`]),
  );
  marketNames["jupiter-lend"] = "Jupiter Lend";
  return buildForecast({
    window: forecastWindow(w),
    cutoff,
    quotes,
    recorderShadow,
    oracles,
    loans,
    marketNames,
    assets: ASSETS.map((a) => a.asset),
    checkpoint,
    source: {
      recorder: RECORDER_PUBLIC_URL,
      tables:
        "quotes, shadow_prices (recorder-v1 fallback), oracle_prices, mint_multipliers, loans",
      engine: "@unfreeze/engine buildForecast",
    },
  });
}

export interface StoredForecast {
  checkpoint: ForecastCheckpoint;
  cutoff: Date;
  t1: Date;
  t2: Date;
  reveal_at: Date;
  sha256: string;
  body: string;
  created_at: Date;
}

/**
 * The call that is due at `nowSec`, if any: the Sunday call from its cut-off to T1, the Monday call
 * (Kamino) from 09:00 ET to T2. A call is never made once its checkpoint has passed.
 */
export function dueForecast(
  nowSec: number,
): { checkpoint: ForecastCheckpoint; w: FreezeWindow; cutoff: number; revealAt: number } | null {
  const w = currentOrNextFreeze(nowSec);
  const sunday = forecastCutoff(w);
  if (nowSec >= sunday && nowSec < w.t1)
    return { checkpoint: "T1", w, cutoff: sunday, revealAt: forecastRevealAt(w) };
  const monday = forecastCutoffT2(w);
  if (nowSec >= monday && nowSec < w.t2)
    return { checkpoint: "T2", w, cutoff: monday, revealAt: forecastRevealAtT2(w) };
  return null;
}

/**
 * Store the call that is due once its cut-off minute has been recorded. Runs from the recorder loop;
 * a forecast is written once per cut-off (unique), never rewritten.
 */
export async function maybeForecast(
  db: Db,
  now: Date,
): Promise<{ checkpoint: ForecastCheckpoint; cutoff: string; sha256: string } | null> {
  const nowSec = Math.floor(now.getTime() / 1000);
  const due = dueForecast(nowSec);
  if (!due) return null;
  const { checkpoint, w, cutoff, revealAt } = due;
  const done = await db.query("select 1 from forecasts where cutoff = $1", [
    new Date(cutoff * 1000),
  ]);
  if (done.rowCount) return null;
  // Wait until the cut-off minute's tick has finished, or 3 minutes past the cut-off at most.
  const tick = await db.query(
    "select 1 from ticks where minute >= $1 and finished_at is not null limit 1",
    [new Date(cutoff * 1000)],
  );
  if (!tick.rowCount && nowSec < cutoff + 180) return null;
  const file = await loadForecastFile(db, w, cutoff, checkpoint);
  const body = canonicalJson(file);
  const sha256 = sha256Hex(body);
  await db.query(
    "insert into forecasts (cutoff, t1, t2, reveal_at, sha256, body, checkpoint) values ($1, $2, $3, $4, $5, $6, $7) on conflict (cutoff) do nothing",
    [
      new Date(cutoff * 1000),
      new Date(w.t1 * 1000),
      new Date(w.t2 * 1000),
      new Date(revealAt * 1000),
      sha256,
      body,
      checkpoint,
    ],
  );
  return { checkpoint, cutoff: new Date(cutoff * 1000).toISOString(), sha256 };
}

/** What /api/forecast serves: the public part before the reveal, everything after. */
export function forecastView(f: StoredForecast, now: Date) {
  const revealed = now >= f.reveal_at;
  const file = JSON.parse(f.body) as ForecastFile;
  return {
    checkpoint: f.checkpoint,
    cutoff: f.cutoff,
    t1: f.t1,
    t2: f.t2,
    revealAt: f.reveal_at,
    createdAt: f.created_at,
    sha256: f.sha256,
    revealed,
    file: revealed ? file : publicForecast(file),
    raw: revealed
      ? `${RECORDER_PUBLIC_URL}/api/forecast/raw?cutoff=${f.cutoff.toISOString()}`
      : null,
    attribution: "Data by CoinGecko API",
  };
}

/**
 * Forecast against the first print of each oracle after the cut-off (recorder minutes, per share at
 * the multiplier stored in the forecast). The Monday call (T2) is scored on the oracle's reading at
 * 10:00 ET instead, the rule sealed in its file. The per-loan outcome is served only once revealed.
 */
export async function reconcileStored(db: Db, f: StoredForecast, now: Date) {
  const file = JSON.parse(f.body) as ForecastFile;
  const cutoffSec = Math.floor(f.cutoff.getTime() / 1000);
  const monday = f.checkpoint === "T2";
  const t2Sec = Math.floor(f.t2.getTime() / 1000);
  // Two minutes of grace, so the 10:00 ET minute has been recorded before it is scored.
  const scored = now.getTime() / 1000 >= t2Sec + FORECAST_T2_SCORE_AFTER_SEC + 120;
  const until = new Date(Math.min(now.getTime(), f.t2.getTime() + 3 * 3600_000));
  const prints: OraclePrint[] = [];
  for (const s of file.stocks) {
    for (const o of s.oracles) {
      const r = await db.query<{ minute: Date; price: string }>(
        `select minute, price::text from oracle_prices
         where asset = $1 and protocol = $2 and market = $3 and account = $4 and minute between $5 and $6 and price is not null
         order by minute`,
        [s.asset, o.protocol, o.market, o.account, f.cutoff, until],
      );
      const series = r.rows.map((x) => ({
        at: new Date(x.minute).toISOString(),
        price: (Number(x.price) / Number(o.multiplier)).toString(),
      }));
      const fp = monday
        ? scored
          ? scoringPrint(series, t2Sec)
          : null
        : firstPrint(series, o.frozen, cutoffSec);
      if (fp)
        prints.push({
          asset: s.asset,
          protocol: o.protocol,
          market: o.market,
          price: fp.price,
          at: fp.at,
        });
    }
  }
  const revealed = now >= f.reveal_at;
  return {
    checkpoint: f.checkpoint,
    cutoff: f.cutoff,
    t1: f.t1,
    t2: f.t2,
    sha256: f.sha256,
    revealed,
    asOf: until,
    prints,
    summary: reconcileForecast(file, prints),
    loans: revealed ? reconcileLoans(file, prints) : null,
    attribution: "Data by CoinGecko API",
  };
}
