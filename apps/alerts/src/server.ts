import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { HttpError, type Alerts } from "./alerts";

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  let s = "";
  for await (const chunk of req) {
    s += chunk;
    if (s.length > 16_384) throw new HttpError(413, "Body too large.");
  }
  if (!s) return {};
  try {
    return JSON.parse(s) as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "Body is not JSON.");
  }
}

function secretOk(req: IncomingMessage, secret: string): boolean {
  if (!secret) return true;
  const got = Buffer.from(String(req.headers["x-alerts-secret"] ?? ""));
  const want = Buffer.from(secret);
  return got.length === want.length && timingSafeEqual(got, want);
}

/**
 * HTTP API for the web app (which proxies it): every /api route needs `x-alerts-secret`.
 * Rule management routes also need the rule's own `x-manage-token`, which only its creator holds.
 */
export function startServer(alerts: Alerts, port: number, secret: string) {
  const server = createServer(async (req, res) => {
    const u = new URL(req.url ?? "/", "http://x");
    const p = u.pathname;
    try {
      if (p === "/health" || p === "/") {
        await alerts.db.query("select 1");
        return send(res, 200, {
          ok: true,
          service: "unfreeze-alerts",
          telegram: { enabled: alerts.tg.enabled, username: alerts.tg.username },
          lastRun: alerts.lastRun,
        });
      }
      if (!p.startsWith("/api/")) return send(res, 404, { error: "Not found." });
      if (!secretOk(req, secret)) return send(res, 401, { error: "Missing or wrong x-alerts-secret." });
      const token = String(req.headers["x-manage-token"] ?? "");
      if (p === "/api/info" && req.method === "GET")
        return send(res, 200, { telegram: { enabled: alerts.tg.enabled, username: alerts.tg.username }, lastRun: alerts.lastRun });
      if (p === "/api/rules" && req.method === "GET") return send(res, 200, { rules: await alerts.listRules(u.searchParams.get("wallet") ?? "") });
      if (p === "/api/rules" && req.method === "POST") return send(res, 201, await alerts.createRule(await readJson(req)));
      if (p === "/api/events" && req.method === "GET")
        return send(res, 200, { events: await alerts.events(u.searchParams.get("wallet") ?? "", Number(u.searchParams.get("limit") ?? 50)) });
      const m = /^\/api\/rules\/([A-Za-z0-9_-]{6,32})(\/test)?$/.exec(p);
      if (m && !m[2] && req.method === "DELETE") return send(res, 200, await alerts.deleteRule(m[1]!, token));
      if (m && m[2] && req.method === "POST") return send(res, 200, { event: await alerts.testRule(m[1]!, token) });
      if (p === "/api/run" && req.method === "POST") return send(res, 200, await alerts.run());
      return send(res, 404, { error: "Not found." });
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      console.error("[http]", e);
      return send(res, 500, { error: e instanceof Error ? e.message : String(e) });
    }
  });
  server.listen(port, () => console.log(`[http] listening on ${port}`));
  return server;
}
