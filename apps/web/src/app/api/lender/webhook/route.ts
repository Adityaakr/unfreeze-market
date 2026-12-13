import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { NextResponse, type NextRequest } from "next/server";
import { MODE_COOKIE, resolveMode } from "@/lib/desk/mode";
import { buildReport } from "@/lib/lender/report";
import { loadLenderFull, marketParam } from "@/lib/lender/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function privateIp(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v.startsWith("::ffff:")) return privateIp(v.slice(7));
    return (
      v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80")
    );
  }
  const [a = 0, b = 0] = ip.split(".").map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  );
}

/** Only public https endpoints: no localhost, private ranges or link-local (no SSRF into our network). */
async function checkUrl(raw: unknown): Promise<URL | string> {
  if (typeof raw !== "string" || raw.length > 2048) return "url is required";
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "url is not a URL";
  }
  if (u.protocol !== "https:") return "url must be https";
  if (u.username || u.password) return "url must not carry credentials";
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal"))
    return "url must be a public host";
  const ips = isIP(host)
    ? [host]
    : (await lookup(host, { all: true }).catch(() => [])).map((a) => a.address);
  if (ips.length === 0) return "url host does not resolve";
  if (ips.some(privateIp)) return "url must be a public host";
  return u;
}

/**
 * POST /api/lender/webhook {url, market?, mode?}: posts the weekend report summary (the same numbers
 * as the screen and the export, without the full positions list) as JSON to a risk team's https
 * endpoint and answers the endpoint's status. Nothing is stored.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as {
    url?: unknown;
    market?: unknown;
    mode?: unknown;
  } | null;
  const target = await checkUrl(body?.url);
  if (typeof target === "string") return NextResponse.json({ error: target }, { status: 400 });
  const mode = resolveMode(
    typeof body?.mode === "string" ? body.mode : null,
    req.cookies.get(MODE_COOKIE)?.value,
  );
  const full = await loadLenderFull(
    mode,
    marketParam(typeof body?.market === "string" ? body.market : null),
  );
  const report = buildReport(full.data, full.allPositions, false);
  const started = Date.now();
  try {
    const res = await fetch(target, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "Unfreeze-Lender-Webhook/1" },
      body: JSON.stringify(report),
      redirect: "manual",
      signal: AbortSignal.timeout(8_000),
    });
    return NextResponse.json({
      ok: res.ok,
      status: res.status,
      ms: Date.now() - started,
      sent: {
        title: report.title,
        generatedAt: report.generatedAt,
        bytes: JSON.stringify(report).length,
      },
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : String(e) },
      { status: 502 },
    );
  }
}
