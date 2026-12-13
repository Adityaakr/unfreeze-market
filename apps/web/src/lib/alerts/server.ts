import "server-only";

/**
 * Thin proxy to the alerts service (apps/alerts on Railway). The service holds rules and the inbox
 * in the recorder's Postgres, which has no public proxy, so the web app talks to it over HTTP with
 * a shared secret. ALERTS_API_URL unset = alerts are off and the screen says so.
 */
export function alertsConfigured(): boolean {
  return Boolean(process.env.ALERTS_API_URL);
}

export async function alertsFetch(
  path: string,
  init: { method?: string; body?: unknown; manageToken?: string | null; timeoutMs?: number } = {},
): Promise<Response> {
  const base = (process.env.ALERTS_API_URL ?? "").replace(/\/+$/, "");
  if (!base)
    return Response.json(
      { error: "Alerts are not configured on this deployment (ALERTS_API_URL). See docs/alerts.md." },
      { status: 503 },
    );
  const headers: Record<string, string> = { "x-alerts-secret": process.env.ALERTS_API_SECRET ?? "" };
  if (init.body !== undefined) headers["content-type"] = "application/json";
  if (init.manageToken) headers["x-manage-token"] = init.manageToken;
  try {
    const res = await fetch(`${base}${path}`, {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
      signal: AbortSignal.timeout(init.timeoutMs ?? 15_000),
    });
    const text = await res.text();
    return new Response(text, { status: res.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  } catch (e) {
    return Response.json({ error: `Alerts service unreachable: ${e instanceof Error ? e.message : String(e)}` }, { status: 502 });
  }
}
