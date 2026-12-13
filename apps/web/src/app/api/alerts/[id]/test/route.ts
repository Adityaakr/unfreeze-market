import type { NextRequest } from "next/server";
import { alertsFetch } from "@/lib/alerts/server";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

/** POST /api/alerts/<id>/test with header x-manage-token: reads the loan now and sends a test alert on every channel. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[A-Za-z0-9_-]{6,32}$/.test(id)) return Response.json({ error: "Bad rule id." }, { status: 400 });
  return alertsFetch(`/api/rules/${id}/test`, { method: "POST", manageToken: req.headers.get("x-manage-token"), timeoutMs: 85_000 });
}
