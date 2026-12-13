import type { NextRequest } from "next/server";
import { alertsFetch } from "@/lib/alerts/server";

export const dynamic = "force-dynamic";

/** DELETE /api/alerts/<id> with header x-manage-token: removes the rule. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[A-Za-z0-9_-]{6,32}$/.test(id)) return Response.json({ error: "Bad rule id." }, { status: 400 });
  return alertsFetch(`/api/rules/${id}`, { method: "DELETE", manageToken: req.headers.get("x-manage-token") });
}
