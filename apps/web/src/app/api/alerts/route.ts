import type { NextRequest } from "next/server";
import { alertsFetch } from "@/lib/alerts/server";

export const dynamic = "force-dynamic";

const WALLET = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/**
 * GET /api/alerts?wallet=: service info, the wallet's rules and its inbox (fired alerts).
 * POST /api/alerts {wallet, loan?, metric, threshold, target?, webhookUrl?, telegram?}: new rule;
 * the answer carries the rule's manage token (kept by the browser) and the Telegram link.
 */
export async function GET(req: NextRequest) {
  const wallet = (req.nextUrl.searchParams.get("wallet") ?? "").trim();
  const infoRes = await alertsFetch("/api/info");
  const info = await infoRes.json().catch(() => ({}));
  if (!infoRes.ok) return Response.json({ configured: false, ...info }, { status: 200 });
  if (!wallet) return Response.json({ configured: true, ...info });
  if (!WALLET.test(wallet)) return Response.json({ error: "Not a Solana address." }, { status: 400 });
  const [rules, events] = await Promise.all([
    alertsFetch(`/api/rules?wallet=${wallet}`).then((r) => r.json()),
    alertsFetch(`/api/events?wallet=${wallet}&limit=50`).then((r) => r.json()),
  ]);
  return Response.json(
    { configured: true, ...info, rules: rules.rules ?? [], events: events.events ?? [] },
    { headers: { "cache-control": "no-store" } },
  );
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return Response.json({ error: "Send a JSON rule." }, { status: 400 });
  return alertsFetch("/api/rules", { method: "POST", body });
}
