import { NextResponse } from "next/server";
import { loadUsage, loadSample } from "@/lib/cg/usage";

export const dynamic = "force-dynamic";

/**
 * GET /api/cg/usage → endpoint catalog, call budget, this server's call stats and the key's monthly
 * credits. GET /api/cg/usage?sample=<catalog id> → a sanitised live sample of that endpoint.
 */
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("sample");
  if (id) {
    const s = await loadSample(id);
    if (!s) return NextResponse.json({ error: `no live sample for ${id}` }, { status: 404 });
    return NextResponse.json(s, {
      headers: { "cache-control": "public, s-maxage=120, stale-while-revalidate=600" },
    });
  }
  return NextResponse.json(await loadUsage(), { headers: { "cache-control": "no-store" } });
}
