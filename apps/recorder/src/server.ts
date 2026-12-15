import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { canonicalJson, currentOrNextFreeze, publicForecast } from "@unfreeze/engine";
import type { Db } from "./db";
import { forecastView, loadForecastFile, reconcileStored, sha256Hex, type StoredForecast } from "./forecast";
import type { Recorder } from "./recorder";

const ASSET_RE = /^[A-Z]{1,8}$/;

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": "*",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(body));
}

function parseTime(v: string | null, fallback: Date): Date {
  if (!v) return fallback;
  const d = new Date(/^\d+$/.test(v) ? Number(v) * (v.length <= 10 ? 1000 : 1) : v);
  return Number.isNaN(d.getTime()) ? fallback : d;
}

/** `?checkpoint=T2` asks for the Kamino call (locked at 09:00 ET); anything else is the Sunday call. */
const checkpointOf = (u: URL): "T1" | "T2" => (u.searchParams.get("checkpoint") === "T2" ? "T2" : "T1");

/** Read-only HTTP API over the recorded data. Every row carries "Data by CoinGecko API" where it applies. */
export function startServer(db: Db, recorder: Recorder, port: number): void {
  const routes: Record<string, (u: URL) => Promise<unknown>> = {
    "/health": async () => {
      const r = await db.query<{ minute: Date; finished_at: Date | null }>("select minute, finished_at from ticks where finished_at is not null order by minute desc limit 1");
      const last = r.rows[0];
      const age = last ? (Date.now() - new Date(last.finished_at!).getTime()) / 1000 : null;
      return { ok: age !== null && age < 15 * 60, lastMinute: last?.minute ?? null, ageSec: age };
    },
    "/status": async () => {
      const [ticks, counts, usage, shadows] = await Promise.all([
        db.query("select minute, mode, finished_at, cg_calls, rpc_calls, quotes, oracles, loans, jsonb_array_length(errors) as errors from ticks order by minute desc limit 15"),
        db.query("select count(*)::int as ticks_24h, coalesce(sum(cg_calls),0)::int as cg_calls_24h, coalesce(sum(quotes),0)::int as quotes_24h, min(minute) as first_minute from ticks where minute > now() - interval '24 hours'"),
        db.query("select * from api_usage order by at desc limit 1"),
        latestShadows(db),
      ]);
      const total = await db.query("select count(*)::int as ticks, min(minute) as since from ticks");
      return { recorder: recorder.status(), totals: total.rows[0], last24h: counts.rows[0], apiUsage: usage.rows[0] ?? null, recentTicks: ticks.rows, latest: shadows, attribution: "Data by CoinGecko API" };
    },
    "/api/assets": async () => (await db.query("select * from assets order by asset")).rows,
    "/api/latest": async () => ({ rows: await latestShadows(db), attribution: "Data by CoinGecko API" }),
    "/api/shadow": async (u) => {
      const asset = (u.searchParams.get("asset") ?? "").toUpperCase();
      if (!ASSET_RE.test(asset)) throw new HttpError(400, "asset required");
      const to = parseTime(u.searchParams.get("to"), new Date());
      const from = parseTime(u.searchParams.get("from"), new Date(to.getTime() - 24 * 3600_000));
      const r = await db.query(
        "select minute, method, price, band_low, band_high, grade, sources, oracle_price, oracle_protocol, gap_pct, detail->>'oracle_updated_at' as oracle_updated_at from shadow_prices where asset = $1 and minute between $2 and $3 order by minute limit 20000",
        [asset, from, to],
      );
      return { asset, from, to, rows: r.rows, attribution: "Data by CoinGecko API" };
    },
    "/api/oracle": async (u) => {
      const asset = (u.searchParams.get("asset") ?? "").toUpperCase();
      if (!ASSET_RE.test(asset)) throw new HttpError(400, "asset required");
      const to = parseTime(u.searchParams.get("to"), new Date());
      const from = parseTime(u.searchParams.get("from"), new Date(to.getTime() - 24 * 3600_000));
      const r = await db.query(
        `select o.minute, o.protocol, o.market, o.account, o.symbol, o.price, o.oracle_updated_at, o.mint,
                o.extra->>'vault_id' as vault_id, o.extra->>'borrow_token' as borrow_token,
                (select case when m.new_multiplier is not null and m.new_multiplier_effective_at > to_timestamp(0) and m.new_multiplier_effective_at <= o.minute
                             then m.new_multiplier else m.multiplier end
                 from mint_multipliers m where m.mint = o.mint and m.minute <= o.minute order by m.minute desc limit 1) as multiplier
         from oracle_prices o where o.asset = $1 and o.minute between $2 and $3 order by o.minute, o.protocol, o.market limit 50000`,
        [asset, from, to],
      );
      return { asset, from, to, rows: r.rows };
    },
    "/api/quotes": async (u) => {
      const asset = (u.searchParams.get("asset") ?? "").toUpperCase();
      if (!ASSET_RE.test(asset)) throw new HttpError(400, "asset required");
      const at = u.searchParams.get("minute");
      const m = at
        ? parseTime(at, new Date())
        : (await db.query<{ minute: Date }>("select max(minute) as minute from quotes where asset = $1", [asset])).rows[0]?.minute;
      const r = await db.query(
        "select minute, source, venue, instrument, coin_id, price_usd, multiplier, weight_basis, weight_usd, volume_24h_usd, observed_at, stale, anomaly, extra from quotes where asset = $1 and minute = date_trunc('minute', $2::timestamptz) order by source, weight_usd desc nulls last",
        [asset, m],
      );
      return { asset, minute: m, rows: r.rows, attribution: "Data by CoinGecko API" };
    },
    "/api/loans": async (u) => {
      // Kamino and Jupiter snapshot on different cadences: return the latest snapshot of each.
      const market = u.searchParams.get("market");
      const protocol = u.searchParams.get("protocol");
      const r = await db.query(
        `with latest as (select protocol, max(minute) as minute from loans where minute > now() - interval '2 days' group by protocol)
         select l.minute, l.protocol, l.market, l.account, l.owner, l.collateral, l.debt, l.deposited_value_usd, l.debt_value_usd,
                l.bf_adjusted_debt_usd, l.allowed_borrow_usd, l.liquidation_borrow_usd, l.last_update_slot, l.extra
         from loans l join latest on l.protocol = latest.protocol and l.minute = latest.minute
         where ($1::text is null or l.market = $1) and ($2::text is null or l.protocol = $2)
         order by l.debt_value_usd desc nulls last limit 5000`,
        [market, protocol],
      );
      const snapshots = (
        await db.query(
          `with latest as (select protocol, max(minute) as minute from loans where minute > now() - interval '2 days' group by protocol)
           select l.protocol, l.minute, count(*)::int as rows, sum(l.debt_value_usd) as debt_usd
           from loans l join latest on l.protocol = latest.protocol and l.minute = latest.minute group by l.protocol, l.minute`,
        )
      ).rows;
      return { snapshots, rows: r.rows };
    },
    "/api/forecast": async (u) => {
      const c = u.searchParams.get("cutoff");
      const r = c
        ? await db.query<StoredForecast>("select * from forecasts where cutoff = $1", [parseTime(c, new Date(0))])
        : await db.query<StoredForecast>("select * from forecasts where checkpoint = $1 order by cutoff desc limit 1", [checkpointOf(u)]);
      const f = r.rows[0];
      if (!f) throw new HttpError(404, "no forecast stored yet");
      return forecastView(f, new Date());
    },
    "/api/forecast/reconcile": async (u) => {
      const c = u.searchParams.get("cutoff");
      const r = c
        ? await db.query<StoredForecast>("select * from forecasts where cutoff = $1", [parseTime(c, new Date(0))])
        : await db.query<StoredForecast>("select * from forecasts where checkpoint = $1 order by cutoff desc limit 1", [checkpointOf(u)]);
      const f = r.rows[0];
      if (!f) throw new HttpError(404, "no forecast stored yet");
      return reconcileStored(db, f, new Date());
    },
    "/api/forecasts": async () => {
      const r = await db.query("select checkpoint, cutoff, t1, t2, reveal_at, sha256, created_at from forecasts order by cutoff desc limit 100");
      return { rows: r.rows };
    },
    "/api/forecast/preview": async (u) => {
      // A rehearsal: the forecast as it would be built at `at` (default now). Public part only.
      const at = parseTime(u.searchParams.get("at"), new Date());
      const sec = Math.floor(at.getTime() / 60_000) * 60;
      const file = await loadForecastFile(db, currentOrNextFreeze(sec), sec, checkpointOf(u));
      return { preview: true, sha256: sha256Hex(canonicalJson(file)), file: publicForecast(file), attribution: "Data by CoinGecko API" };
    },
    "/api/ticks": async (u) => {
      const limit = Math.min(1440, Math.max(1, Number(u.searchParams.get("limit") ?? 60)));
      return (await db.query("select * from ticks order by minute desc limit $1", [limit])).rows;
    },
  };

  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const u = new URL(req.url ?? "/", "http://localhost");
      if (req.method === "OPTIONS") {
        res.writeHead(204, { "access-control-allow-origin": "*", "access-control-allow-methods": "GET", "access-control-allow-headers": "*" });
        return res.end();
      }
      if (req.method !== "GET") return send(res, 405, { error: "read-only" });
      if (u.pathname === "/") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        return res.end(STATUS_HTML);
      }
      if (u.pathname === "/api/forecast/raw") {
        // The exact hashed bytes, once revealed: sha256sum of this body equals the published hash.
        const r = await db.query<StoredForecast>("select * from forecasts where cutoff = $1", [parseTime(u.searchParams.get("cutoff"), new Date(0))]);
        const f = r.rows[0];
        if (!f) return send(res, 404, { error: "no forecast for that cutoff" });
        if (new Date() < f.reveal_at) return send(res, 403, { error: "not revealed yet", revealAt: f.reveal_at, sha256: f.sha256 });
        res.writeHead(200, { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*", "cache-control": "no-store", "x-sha256": f.sha256 });
        return res.end(f.body);
      }
      const h = routes[u.pathname];
      if (!h) return send(res, 404, { error: "not found", routes: Object.keys(routes) });
      const body = await h(u);
      const status = u.pathname === "/health" && !(body as { ok: boolean }).ok ? 503 : 200;
      send(res, status, body);
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      send(res, 500, { error: e instanceof Error ? e.message : String(e) });
    }
  });
  server.listen(port, () => console.log(`[server] listening on :${port}`));
}

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function latestShadows(db: Db): Promise<unknown[]> {
  const r = await db.query(
    `select distinct on (asset) asset, minute, method, price, band_low, band_high, grade, sources, oracle_price, oracle_protocol, gap_pct, detail->>'oracle_updated_at' as oracle_updated_at
     from shadow_prices where minute > now() - interval '1 day' order by asset, minute desc`,
  );
  return r.rows;
}

const STATUS_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>Unfreeze recorder</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font:14px/1.5 ui-sans-serif,system-ui;background:#0b0d12;color:#e6e8ee;margin:0;padding:24px}h1{font-size:18px;margin:0 0 4px}
.muted{color:#8a90a2}table{border-collapse:collapse;width:100%;margin-top:16px}td,th{padding:6px 10px;border-bottom:1px solid #1d2130;text-align:right;font-family:ui-monospace,monospace;font-size:13px}
th:first-child,td:first-child{text-align:left}.A{color:#3ddc97}.B{color:#f5c451}.C{color:#8a90a2}.ok{color:#3ddc97}.bad{color:#ff6b6b}</style></head>
<body><h1>Unfreeze recorder</h1><div class="muted" id="meta">loading…</div>
<table><thead><tr><th>Asset</th><th>Oracle</th><th>Oracle updated</th><th>Shadow</th><th>Band</th><th>Gap %</th><th>Grade</th><th>Sources</th></tr></thead><tbody id="rows"></tbody></table>
<p class="muted">Shadow prices are Unfreeze's own computation (method recorder-v1), not CoinGecko fields. Data by CoinGecko API. Measures risk; not financial advice.</p>
<script>
const f=(v,d=2)=>v==null?'–':Number(v).toFixed(d);
async function load(){const s=await (await fetch('/status')).json();const h=await (await fetch('/health')).json();
document.getElementById('meta').innerHTML='<span class="'+(h.ok?'ok':'bad')+'">'+(h.ok?'recording':'stale')+'</span> · last minute '+(h.lastMinute||'–')+' · '+s.totals.ticks+' ticks since '+s.totals.since+' · ws '+s.recorder.ws.state+' ('+s.recorder.ws.trades+' trades) · CoinGecko credits left '+(s.apiUsage?s.apiUsage.remaining:'–');
document.getElementById('rows').innerHTML=s.latest.map(r=>'<tr><td>'+r.asset+'</td><td>'+f(r.oracle_price)+'</td><td>'+(r.oracle_updated_at||'–').replace('T',' ').slice(0,16)+'</td><td>'+f(r.price)+'</td><td>'+f(r.band_low)+' – '+f(r.band_high)+'</td><td>'+f(r.gap_pct,2)+'</td><td class="'+(r.grade||'C')+'">'+(r.grade||'–')+'</td><td>'+r.sources+'</td></tr>').join('');}
load();setInterval(load,30000);
</script></body></html>`;
